// Conditional transmit-ready timings from the headless board verification.
export function experimentalSerial(machine,interval=3061,onF0Transmit=null){
  const {usart,usartd0:d,cpu}=machine, ctx=()=>({pcWord:cpu.pc});
  const normal=usart.dataRegisterEmptyAt.bind(usart);
  let nextHolding=0,txEnd=0;
  usart.dataRegisterEmptyAt=c=>usart.unresolvedQueuedFrame===null?normal(c):c>=nextHolding;
  usart.onAccess=e=>{
    if(e.register==='DATA'&&e.accepted){nextHolding=Math.max(e.cycle,txEnd);txEnd=nextHolding+interval;onF0Transmit?.(e.value,txEnd);}
  };
  let enabled=false,preloaded=null,readyAt=0,endQuarters=0;
  const stats={accepted:0,rejected:0}, ready=c=>preloaded===null&&c>=readyAt;
  d.interrupts.dataRegisterEmpty=ready;
  const io=cpu.bus.mmio.handlers;
  io.get(0x9a4).write=(v,c)=>{
    if((v&8)&&!enabled){
      enabled=true;
      if(preloaded!==null){readyAt=c;endQuarters=4*c+640;preloaded=null;d.control.transmitBuffer=null;}
    }else if(!(v&8))enabled=false;
    return d.control.access('write',v,c,ctx);
  };
  io.get(0x9a0).write=(v,c)=>{
    if(!ready(c)){stats.rejected++;return v;}
    stats.accepted++;
    if(!enabled){preloaded=v;d.control.transmitBuffer=v;return v;}
    const {bsel,bscale}=d.baudHigh.snapshot();
    const duration=d.frame.ctrlc===11&&bsel===1049&&bscale===-6?12243:640;
    const start=Math.max(4*c,endQuarters);
    readyAt=Math.ceil(start/4);endQuarters=start+duration;
    return v;
  };
  return {stats,f0ReadyAt:()=>nextHolding,next:c=>readyAt>c?readyAt:Infinity};
}
