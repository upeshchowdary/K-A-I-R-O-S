class KairosPCM extends AudioWorkletProcessor {
  constructor() {
    super();
    this.size=Math.round(sampleRate*.024);
    this.block=new Float32Array(this.size);
    this.used=0;
    this.port.onmessage=(event)=>{
      if(event.data==="flush"){
        if(this.used){
          const tail=this.block.slice(0,this.used);
          this.port.postMessage(tail,[tail.buffer]);
          this.used=0;
        }
        this.port.postMessage("flushed");
      }
    };
  }
  process(inputs) {
    const input=inputs[0]?.[0];
    if(input?.length){
      let cursor=0;
      while(cursor<input.length){
        const count=Math.min(this.size-this.used,input.length-cursor);
        this.block.set(input.subarray(cursor,cursor+count),this.used);
        this.used+=count;cursor+=count;
        if(this.used===this.size){
          const complete=this.block;
          this.port.postMessage(complete,[complete.buffer]);
          this.block=new Float32Array(this.size);
          this.used=0;
        }
      }
    }
    return true;
  }
}
registerProcessor("kairos-pcm",KairosPCM);
