/* AudioWorklet: mono PCM16, 24 kHz, ~100 ms chunks. Native context resampling
   is preferred; the accumulator also handles devices with another sample rate. */
class MurmwickCapture extends AudioWorkletProcessor {
  constructor(options){
    super();this.chunk=new Int16Array(2400);this.offset=0;this.phase=0;this.sum=0;this.count=0;this.power=0;
    this.live=options?.processorOptions?.live===true;this.windowPower=0;
    this.port.onmessage=e=>{if(e.data==='flush'){this.flush();this.port.postMessage({flushed:true});}};
  }
  flush(){if(this.offset){const bytes=this.chunk.slice(0,this.offset).buffer,level=Math.sqrt(this.power/this.offset);this.port.postMessage({audio:bytes,level},[bytes]);this.offset=0;this.power=0;}}
  process(inputs,outputs){
    for(const output of outputs)for(const channel of output)channel.fill(0);
    const samples=inputs[0]?.[0];if(!samples)return true;
    for(const raw of samples){
      const sample=Number.isFinite(raw)?raw:0;
      this.sum+=sample;this.count++;this.phase+=24000;
      if(this.phase>=sampleRate){const value=Math.max(-1,Math.min(1,this.sum/this.count));this.sum=0;this.count=0;
        while(this.phase>=sampleRate){
          this.phase-=sampleRate;this.power+=value*value;this.chunk[this.offset++]=value<0?value*32768:value*32767;
          // Local 20 ms windows only. Preserve the provider's PCM framing.
          if(this.live){
            this.windowPower+=value*value;
            if(this.offset%480===0){this.port.postMessage({bargeLevel:Math.sqrt(this.windowPower/480)});this.windowPower=0;}
          }
          if(this.offset===this.chunk.length)this.flush();
        }
      }
    }
    return true;
  }
}
registerProcessor('murmwick-capture',MurmwickCapture);
