function requireOrbit(condition) {
  if (!condition) throw new Error('Calibration wait diverged from its verified steady-state orbit');
}
// These two firmware loops only load stable SRAM counters. Execute two full
// orbits literally before folding identical orbits up to the next hardware event.
export function advanceCalibration(m,dre,limit){
  const {cpu,pmic,timer,counter}=m,start=cpu.pc,now=cpu.cycles;
  if(start!==0x13570&&start!==0x1358a)return null;
  const flag=cpu.sram[0x25f4],n=cpu.sram[0x2189]+cpu.sram[0x218a]*256+cpu.sram[0x218b]*65536+cpu.sram[0x218c]*16777216;
  if(n>=15001||flag>=(start===0x13570?1:2)||!dre||!(cpu.sreg&128)||pmic.executingLevel||
    cpu.steps<cpu.interruptEnableStep||cpu.bus.interruptsInhibited()||pmic.pending(now)||
    m.port.unobservedPins||(m.port.int0Mask&~4)||m.spic.busy||m.spie.busy||m.spic.selectUnresolved||
    m.spie.selectUnresolved||[m.spic,m.spie].some(s=>s.needsClock&&s.selectLevel()!=='output')||
    m.twi.needsClock||m.adca.needsClock||m.nvm.operation||m.nvm.activity.pending)return null;
  const {divider}=timer.snapshot(now);
  if(!divider||!(m.tcc0.intctrla&3)||m.tcc0.overflowFlag||(timer.waveform?.ctrlb&7))return null;
  const wrap=(counter.cnt>counter.per?65535:counter.per)-counter.cnt+1;
  const top=counter.cnt<counter.per?counter.per-counter.cnt:wrap+counter.per;
  const boundary=Math.min((Math.floor(now/divider)+top)*divider,dre.next(now),limit);
  if(boundary-now<128)return null;
  function orbit(){
    const begin=cpu.cycles,steps=cpu.steps;
    do{
      const e=cpu.step();
      requireOrbit(e.eventType==='instruction');
      requireOrbit(e.accesses.every(a=>a.kind==='fetch'||a.space==='sram'&&a.kind==='read'));
      m.advance(cpu.cycles);
      requireOrbit(cpu.steps-steps<=20);
    }while(cpu.pc!==start);
    return [cpu.cycles-begin,cpu.steps-steps];
  }
  const one=orbit(),regs=cpu.r.slice(),flags=cpu.sreg,two=orbit();
  requireOrbit(one[0]===two[0] && one[1]===two[1] && one[0]<32 &&
    regs.every((value,i)=>value===cpu.r[i]) && cpu.sreg===flags);
  const rounds=Math.floor((boundary-cpu.cycles)/one[0]);
  if(rounds){cpu.steps+=rounds*one[1];cpu.advanceCycles(rounds*one[0]);m.advance(cpu.cycles);}
  return {literal:2,rounds,clocks:cpu.cycles-now,steps:(2+rounds)*one[1]};
}
