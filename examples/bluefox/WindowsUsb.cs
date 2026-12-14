// Small, dependency-free Windows helpers for PowerShell. These are separate
// paths: read a selected camera's descriptors through its parent hub, or talk
// via WinUSB to the private XBF1 interface. No driver installation or binding.
using System;
using System.ComponentModel;
using System.Runtime.InteropServices;
using Microsoft.Win32.SafeHandles;

namespace BlueFoxLab {
    public static class WindowsUsb {
        static readonly Guid Hub = new Guid("f18a0e88-c30c-11d0-8815-00a0c906bed8");
        static readonly Guid Lab = new Guid("a07aeaab-c6c8-4735-9a75-fee3e7dc4a3c");

        [DllImport("cfgmgr32.dll", CharSet = CharSet.Unicode)]
        static extern int CM_Get_Device_Interface_List_Size(out uint size, ref Guid type, string instance, uint flags);
        [DllImport("cfgmgr32.dll", CharSet = CharSet.Unicode)]
        static extern int CM_Get_Device_Interface_List(ref Guid type, string instance, [Out] char[] paths, uint size, uint flags);
        [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
        static extern SafeFileHandle CreateFile(string path, uint access, uint share, IntPtr security,
                                                uint action, uint flags, IntPtr template);
        [DllImport("kernel32.dll", SetLastError = true)]
        static extern bool DeviceIoControl(SafeFileHandle file, uint code, byte[] input, uint inputSize,
                                           [Out] byte[] output, uint outputSize, out uint received, IntPtr overlapped);

        static string[] Paths(Guid type, string instance) {
            uint size;
            if (CM_Get_Device_Interface_List_Size(out size, ref type, instance, 0) != 0 || size > 1048576)
                throw new InvalidOperationException("USB-Schnittstellen konnten nicht abgefragt werden.");
            var paths = new char[size];
            if (CM_Get_Device_Interface_List(ref type, instance, paths, size, 0) != 0)
                throw new InvalidOperationException("USB-Liste hat sich geaendert. Bitte erneut versuchen.");
            return new string(paths).Split(new char[] { '\0' }, StringSplitOptions.RemoveEmptyEntries);
        }

        static SafeFileHandle Open(string path, bool overlapped) {
            var handle = CreateFile(path, overlapped ? 0xc0000000U : 0x40000000U,
                3, IntPtr.Zero, 3, overlapped ? 0x40000000U : 0, IntPtr.Zero);
            if (handle.IsInvalid) throw new Win32Exception();
            return handle;
        }

        // IOCTL_USB_GET_NODE_CONNECTION_INFORMATION_EX and
        // IOCTL_USB_GET_DESCRIPTOR_FROM_NODE_CONNECTION from usbioctl.h.
        // No other hub requests are issued. The hub handle uses GENERIC_WRITE
        // as in Microsoft's USBView sample, even for these two queries.
        static byte[] Query(SafeFileHandle hub, uint code, byte[] request) {
            uint count;
            var result = new byte[request.Length];
            if (!DeviceIoControl(hub, code, request, (uint)request.Length, result,
                                 (uint)result.Length, out count, IntPtr.Zero)) throw new Win32Exception();
            Array.Resize(ref result, (int)count);
            return result;
        }

        static byte[] Connection(SafeFileHandle hub, uint port, ushort vid, ushort pid) {
            var request = new byte[4096];
            BitConverter.GetBytes(port).CopyTo(request, 0);
            byte[] info = Query(hub, 0x220448, request);
            // Packed fields: port, 18-byte device descriptor, config, speed,
            // isHub, address, pipe count, connection status.
            if (info.Length < 35 || BitConverter.ToUInt32(info, 31) != 1 || info[4] != 18 || info[5] != 1 ||
                BitConverter.ToUInt16(info, 12) != vid || BitConverter.ToUInt16(info, 14) != pid || info[24] != 0)
                throw new InvalidOperationException("Port oder USB-Kennung stimmt nicht mehr.");
            if (info[23] != 2) throw new InvalidOperationException("Keine High-Speed-Verbindung.");
            var device = new byte[18];
            Array.Copy(info, 4, device, 0, 18);
            return device;
        }

        static byte[] Request(SafeFileHandle hub, uint port, byte kind, ushort length) {
            var request = new byte[12 + length];
            BitConverter.GetBytes(port).CopyTo(request, 0);
            request[4] = 0x80;
            request[5] = 6;
            request[7] = kind;
            BitConverter.GetBytes(length).CopyTo(request, 10);
            byte[] reply = Query(hub, 0x220410, request);
            if (reply.Length != request.Length || reply[13] != kind)
                throw new InvalidOperationException("Unvollstaendiger USB-Deskriptor.");
            var data = new byte[length];
            Array.Copy(reply, 12, data, 0, length);
            return data;
        }

        // As in USBView, get the nine-byte header first, then wTotalLength.
        static byte[] Configuration(SafeFileHandle hub, uint port, byte kind) {
            byte[] header = Request(hub, port, kind, 9);
            ushort size = BitConverter.ToUInt16(header, 2);
            if (header[0] != 9 || size < 9) throw new InvalidOperationException("USB-Laenge ungueltig.");
            byte[] data = Request(hub, port, kind, size);
            if (BitConverter.ToUInt16(data, 2) != size) throw new InvalidOperationException("USB-Laenge geaendert.");
            return data;
        }

        static string OptionalDescriptor(SafeFileHandle hub, uint port, byte kind) {
            try { return Hex(kind == 6 ? Request(hub, port, 6, 10) : Configuration(hub, port, 7)); }
            catch (Win32Exception) { return null; }
            catch (InvalidOperationException) { return null; }
        }

        static string Hex(byte[] data) { return BitConverter.ToString(data).Replace("-", ""); }

        public static string[] ReadProfile(string parent, uint port, ushort vid, ushort pid) {
            if (String.IsNullOrEmpty(parent) || port == 0 || port > 255) throw new ArgumentException("USB-Port fehlt.");
            var hubs = Paths(Hub, parent);
            if (hubs.Length != 1) throw new InvalidOperationException("USB-Hub nicht eindeutig.");
            using (var hub = Open(hubs[0], false)) {
                string device = Hex(Connection(hub, port, vid, pid));
                string config = Hex(Configuration(hub, port, 2));
                // Some Windows hub drivers only expose device/configuration.
                var result = new string[] { device, config, OptionalDescriptor(hub, port, 6), OptionalDescriptor(hub, port, 7) };
                if (Hex(Connection(hub, port, vid, pid)) != device)
                    throw new InvalidOperationException("USB-Geraet hat sich geaendert.");
                return result;
            }
        }

        [StructLayout(LayoutKind.Sequential, Pack = 1)]
        struct Setup {
            public byte type, request;
            public ushort value, index, length;
        }
        [DllImport("winusb.dll", SetLastError = true)]
        static extern bool WinUsb_Initialize(SafeFileHandle device, out IntPtr usb);
        [DllImport("winusb.dll", SetLastError = true)]
        static extern bool WinUsb_Free(IntPtr usb);
        [DllImport("winusb.dll", SetLastError = true)]
        static extern bool WinUsb_ControlTransfer(IntPtr usb, Setup setup, [In, Out] byte[] data, uint length,
                                                  out uint done, IntPtr overlapped);
        [DllImport("winusb.dll", SetLastError = true)]
        static extern bool WinUsb_SetPipePolicy(IntPtr usb, byte pipe, uint policy, uint size, ref uint timeout);
        [DllImport("winusb.dll", SetLastError = true)]
        static extern bool WinUsb_ReadPipe(IntPtr usb, byte pipe, [Out] byte[] data, uint length,
                                           out uint done, IntPtr overlapped);

        public static bool LabPresent() {
            return Paths(Lab, null).Length == 1;
        }

        static byte[] Control(IntPtr usb, byte type, byte request, byte[] bytes) {
            uint done;
            Setup setup = new Setup { type = type, request = request, length = (ushort)bytes.Length };
            if (!WinUsb_ControlTransfer(usb, setup, bytes, setup.length, out done, IntPtr.Zero)) throw new Win32Exception();
            if (done != setup.length) throw new InvalidOperationException("Kurze USB-Antwort.");
            return bytes;
        }

        public static byte[] ReadLabFrame() {
            string[] paths = Paths(Lab, null);
            // 1209:0001 is shared. Only talk to our lab GUID and verify XBF1
            // before sending a command that changes camera state.
            if (paths.Length != 1 || paths[0].IndexOf("#vid_1209&pid_0001#", StringComparison.OrdinalIgnoreCase) < 0)
                throw new InvalidOperationException("Testkamera nicht eindeutig gefunden.");
            using (var device = Open(paths[0], true)) {
                IntPtr usb;
                if (!WinUsb_Initialize(device, out usb)) throw new Win32Exception();
                try {
                    uint timeout = 5000;
                    if (!WinUsb_SetPipePolicy(usb, 0x81, 3, 4, ref timeout)) throw new Win32Exception();
                    var status = Control(usb, 0xc0, 0x40, new byte[24]);
                    if (System.Text.Encoding.ASCII.GetString(status, 0, 4) != "XBF1" || status[14] != 0)
                        throw new InvalidOperationException("Kein freies XBF1-Testgeraet.");
                    Control(usb, 0x40, 0x41, new byte[] {1, 2, 4, 0, 0, 100});
                    Control(usb, 0x40, 0x42, new byte[0]);
                    byte[] image = new byte[320 * 240];
                    uint received;
                    if (!WinUsb_ReadPipe(usb, 0x81, image, (uint)image.Length, out received, IntPtr.Zero))
                        throw new Win32Exception();
                    if (received != image.Length) throw new InvalidOperationException("Bild unvollstaendig.");
                    var result = Control(usb, 0xc0, 0x40, new byte[24]);
                    if (result[14] != 0 || result[15] != 1 || result[20] != 25)
                        throw new InvalidOperationException("Falsches AVR-Ergebnis.");
                    return image;
                } finally { WinUsb_Free(usb); }
            }
        }
    }
}
