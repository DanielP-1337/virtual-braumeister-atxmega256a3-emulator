/*
  ATxmega256A3 PDI reader for an ESP32-C3, Arduino board "ESP32C3 Dev Module".
  GPIO4 -> RESET/PDI_CLK (TQFP64 pin 57)
  GPIO5 -> 330 ohms in series -> PDI_DATA (TQFP64 pin 56)
  GND   -> target GND. Both boards have their own 3.3 V logic supply.

  Serial monitor, 115200 baud, newline: ID or READ. READ emits Intel HEX at
  EEPROM byte offsets 0000..0FFF only after two identical passes in one reset.
  The only STS writes the READ_NVM selector to the volatile NVM.CMD register.
  Protocol: Microchip AVR1612 and XMEGA A Manual chapters 29 and 30.
*/
#include <Arduino.h>
#include <esp_rom_sys.h>
#include <soc/gpio_reg.h>
#include <soc/soc.h>
#include <string.h>

#if !defined(CONFIG_IDF_TARGET_ESP32C3)
#error "Select an ESP32-C3 board for this sketch."
#endif

constexpr uint8_t clockPin = 4;
constexpr uint8_t dataPin = 5;
constexpr uint32_t clockMask = 1UL << clockPin;
constexpr uint32_t dataMask = 1UL << dataPin;
constexpr size_t eepromSize = 4096;
constexpr uint32_t eepromBase = 0x008C0000;
constexpr uint32_t deviceIdBase = 0x01000090;
constexpr uint32_t lockByteAddress = 0x008F0027;
constexpr uint32_t nvmCommand = 0x010001CA;
constexpr uint32_t nvmStatus = 0x010001CF;
constexpr uint8_t readNvm = 0x43;
constexpr uint8_t expectedId[] = {0x1E, 0x98, 0x42};

uint8_t eeprom[eepromSize];
portMUX_TYPE pdiMux = portMUX_INITIALIZER_UNLOCKED;

class PdiReader {
public:
  uint8_t id[3] = {};
  bool haveId = false;
  uint8_t lockByte = 0;
  bool haveLockByte = false;
  uint16_t mismatchOffset = eepromSize;
  const char *error = nullptr;

  void run(bool dump) {
    portENTER_CRITICAL(&pdiMux);
    enterPdi();
    if (enableNvm()) {
      for (size_t i = 0; i < sizeof(id) && !error; ++i) {
        readByteAt(deviceIdBase + i, id[i]);
      }
      haveId = !error;
      if (haveId && memcmp(id, expectedId, sizeof(id)) != 0) {
        error = "Unerwartete Chipkennung";
      }
      if (dump && !error && selectReadableEeprom()) {
        readEepromTwice();
      }
    }

    // Send no further instructions after a damaged frame or a lost clock.
    if (wireSynchronized) {
      sendByte(0xC1);  // STCS RESET
      sendByte(0);
      writeBit(true);
    }
    REG_WRITE(GPIO_ENABLE_W1TC_REG, dataMask | clockMask);
    portEXIT_CRITICAL(&pdiMux);
  }

private:
  bool drivingData = false;
  bool wireSynchronized = false;

  void enterPdi() {
    REG_WRITE(GPIO_OUT_W1TC_REG, clockMask | dataMask);
    REG_WRITE(GPIO_ENABLE_W1TS_REG, clockMask | dataMask);
    drivingData = true;
    esp_rom_delay_us(150);  // Reset the target and let any previous PDI clock expire.
    REG_WRITE(GPIO_OUT_W1TS_REG, dataMask);
    esp_rom_delay_us(5);    // DATA high for longer than the external reset pulse width.
    for (unsigned i = 0; i < 16; ++i) writeBit(true);
  }

  // The host and the XMEGA change DATA at the falling edge and sample at the rising edge.
  void writeBit(bool high) {
    REG_WRITE(GPIO_OUT_W1TC_REG, clockMask);
    if (high) REG_WRITE(GPIO_OUT_W1TS_REG, dataMask);
    else REG_WRITE(GPIO_OUT_W1TC_REG, dataMask);
    esp_rom_delay_us(2);
    REG_WRITE(GPIO_OUT_W1TS_REG, clockMask);
    esp_rom_delay_us(2);
  }

  bool readBit() {
    REG_WRITE(GPIO_OUT_W1TC_REG, clockMask);
    esp_rom_delay_us(2);
    REG_WRITE(GPIO_OUT_W1TS_REG, clockMask);
    bool value = (REG_READ(GPIO_IN_REG) & dataMask) != 0;
    esp_rom_delay_us(2);
    return value;
  }

  void sendByte(uint8_t value) {
    if (!drivingData) {
      // Give the target two idle clocks after its last stop bit before taking DATA.
      readBit();
      readBit();
      REG_WRITE(GPIO_OUT_W1TS_REG, dataMask);
      REG_WRITE(GPIO_ENABLE_W1TS_REG, dataMask);
      drivingData = true;
    }
    writeBit(false);
    bool parity = false;
    for (unsigned bit = 0; bit < 8; ++bit) {
      bool high = (value & (1U << bit)) != 0;
      writeBit(high);
      parity ^= high;
    }
    writeBit(parity);
    writeBit(true);
    writeBit(true);
  }

  bool wireError(const char *message) {
    error = message;
    wireSynchronized = false;
    return false;
  }

  bool receiveByte(uint8_t &value) {
    REG_WRITE(GPIO_ENABLE_W1TC_REG, dataMask);
    drivingData = false;
    // The target may send up to 128 guard bits before the first start bit.
    for (unsigned idle = 0; idle < 320; ++idle) {
      if (readBit()) continue;
      value = 0;
      bool parity = false;
      for (unsigned bit = 0; bit < 8; ++bit) {
        bool high = readBit();
        if (high) value |= 1U << bit;
        parity ^= high;
      }
      const bool parityOk = readBit() == parity;
      const bool stop1 = readBit();
      const bool stop2 = readBit();
      if (!parityOk || !stop1 || !stop2) return wireError("PDI-Paritaets- oder Stoppbitfehler");
      return true;
    }
    return wireError("Keine PDI-Antwort");
  }

  void sendAddress(uint32_t address) {
    for (unsigned i = 0; i < 4; ++i) {
      sendByte(static_cast<uint8_t>(address));
      address >>= 8;
    }
  }

  bool readByteAt(uint32_t address, uint8_t &value) {
    sendByte(0x0C);  // LDS, 4-byte address, 1-byte result
    sendAddress(address);
    return receiveByte(value);
  }

  bool enableNvm() {
    sendByte(0xC1);  // STCS RESET
    sendByte(0x59);
    sendByte(0x81);  // LDCS RESET, bit 0 confirms the target is held in reset.
    uint8_t status;
    if (!receiveByte(status)) return false;
    if (status != 1) return wireError("XMEGA bestaetigt Reset nicht");
    wireSynchronized = true;
    sendByte(0xE0);  // KEY, standard NVM interface activation, least significant byte first
    const uint8_t nvmKey[] = {0xFF, 0x88, 0xD8, 0xCD, 0x45, 0xAB, 0x89, 0x12};
    for (uint8_t b : nvmKey) sendByte(b);
    uint32_t start = micros();
    do {
      sendByte(0x80);  // LDCS STATUS
      if (!receiveByte(status)) return false;
      if (status & 0x02) return true;
    } while (micros() - start < 30000);
    error = "NVM-Schnittstelle wird nicht bereit";
    return false;
  }

  bool selectReadableEeprom() {
    uint32_t start = micros();
    uint8_t status;
    do {
      if (!readByteAt(nvmStatus, status)) return false;
      if ((status & 0x80) == 0) break;
    } while (micros() - start < 30000);
    if (status & 0x80) {
      error = "NVM-Controller bleibt beschaeftigt";
      return false;
    }
    sendByte(0x4C);  // STS, fixed destination and operand; the only store on the PDI bus
    sendAddress(nvmCommand);
    sendByte(readNvm);
    if (!readByteAt(nvmCommand, status)) return false;
    if (status != readNvm) {
      error = "NVM-Lesemodus nicht bestaetigt";
      return false;
    }
    if (!readByteAt(lockByteAddress, lockByte)) return false;
    haveLockByte = true;
    // XMEGA A Manual, table 4-11: 11 = unrestricted, 10 = write lock.
    if ((lockByte & 0x02) == 0) {
      error = "Lockbits erlauben kein externes Auslesen";
      return false;
    }
    return true;
  }

  bool readBlock(uint16_t offset, uint8_t *bytes, uint8_t count) {
    sendByte(0x6B);  // ST ptr, 4-byte immediate (changes only the PDI address pointer)
    sendAddress(eepromBase + offset);
    sendByte(0xA0);  // REPEAT, 1-byte count minus one
    sendByte(count - 1);
    sendByte(0x24);  // LD *ptr++, 1-byte transfers
    for (uint8_t i = 0; i < count; ++i) {
      if (!receiveByte(bytes[i])) return false;
    }
    return true;
  }

  void readEepromTwice() {
    uint8_t check[64];
    for (unsigned pass = 0; pass < 2; ++pass) {
      for (uint16_t offset = 0; offset < eepromSize; offset += sizeof(check)) {
        // Service pending interrupts between complete bursts. A long pause drops PDI.
        // Abort before sending another opcode if the clock could have timed out.
        uint32_t pausedAt = micros();
        portEXIT_CRITICAL(&pdiMux);
        portENTER_CRITICAL(&pdiMux);
        if (micros() - pausedAt > 60) {
          wireError("PDI-Takt unterbrochen, READ wiederholen");
          return;
        }
        uint8_t *out = pass == 0 ? eeprom + offset : check;
        if (!readBlock(offset, out, sizeof(check))) return;
        if (pass == 1) {
          for (size_t i = 0; i < sizeof(check); ++i) {
            if (check[i] != eeprom[offset + i]) {
              mismatchOffset = offset + i;
              error = "Lesedurchlaeufe unterscheiden sich";
              return;
            }
          }
        }
      }
    }
  }
};

void printIntelHex() {
  const char digits[] = "0123456789ABCDEF";
  for (uint16_t offset = 0; offset < eepromSize; offset += 16) {
    uint8_t record[21] = {16, static_cast<uint8_t>(offset >> 8), static_cast<uint8_t>(offset), 0};
    memcpy(record + 4, eeprom + offset, 16);
    uint8_t sum = 0;
    for (unsigned i = 0; i < 20; ++i) sum += record[i];
    record[20] = static_cast<uint8_t>(0 - sum);
    char line[44] = {':'};
    for (size_t i = 0; i < sizeof(record); ++i) {
      line[1 + 2 * i] = digits[record[i] >> 4];
      line[2 + 2 * i] = digits[record[i] & 15];
    }
    Serial.println(line);
  }
  Serial.println(":00000001FF");
}

void handleCommand(const char *command) {
  bool dump = strcmp(command, "READ") == 0;
  if (!dump && strcmp(command, "ID") != 0) {
    Serial.println("Befehle: ID oder READ (mit Zeilenende)");
    return;
  }
  PdiReader reader;
  reader.run(dump);
  if (reader.haveId) Serial.printf("SIG %02X %02X %02X\n", reader.id[0], reader.id[1], reader.id[2]);
  if (reader.haveLockByte) Serial.printf("LOCK %02X\n", reader.lockByte);
  if (reader.error) {
    Serial.printf("FEHLER %s\n", reader.error);
    if (reader.mismatchOffset < eepromSize) Serial.printf("EEPROM-Offset %04X\n", reader.mismatchOffset);
  } else if (dump) {
    Serial.println("OK 4096 Bytes, zweimal gelesen");
    printIntelHex();
  }
}

void setup() {
  pinMode(clockPin, INPUT);
  pinMode(dataPin, INPUT);
  Serial.begin(115200);
  Serial.println("PDI-Leser bereit. Befehle: ID oder READ (mit Zeilenende)");
}

void loop() {
  static char command[5];
  static size_t length = 0;
  static bool tooLong = false;
  while (Serial.available()) {
    char c = static_cast<char>(Serial.read());
    if (c == '\n' || c == '\r') {
      if (tooLong || length) {
        command[length] = '\0';
        handleCommand(tooLong ? "" : command);
        length = 0;
        tooLong = false;
      }
    } else if (length < sizeof(command) - 1 && c != '\0') {
      command[length++] = c;
    } else {
      tooLong = true;
    }
  }
  delay(1);
}
