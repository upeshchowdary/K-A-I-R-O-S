/** Opt-in energy-based endpoint, not speech recognition. User still reviews the final transcript. */
export class PauseEndpoint {
  private noiseFloor=.003;
  private spokenMs=0;
  private silenceMs=0;
  private hasSpeech=false;
  private fired=false;

  constructor(private readonly pauseMs=900, private readonly minSpeechMs=180){}

  /** True once real speech (not a click or a breath) has been heard. */
  get heard():boolean{return this.hasSpeech;}

  push(frame:Float32Array,rate:number):boolean{
    if(this.fired||!frame.length||!Number.isFinite(rate)||rate<=0)return false;
    let sum=0;
    for(const v of frame)sum+=v*v;
    const rms=Math.sqrt(sum/frame.length);
    const duration=frame.length/rate*1000;
    const above=rms>Math.max(.009, this.noiseFloor*3);
    if(above){
      this.spokenMs+=duration;
      this.silenceMs=0;
      if(this.spokenMs>=this.minSpeechMs)this.hasSpeech=true;
    }else{
      if(!this.hasSpeech){
        this.spokenMs=0;
        this.noiseFloor=Math.min(.02,.98*this.noiseFloor+.02*rms);
      }else{
        this.silenceMs+=duration;
        if(this.silenceMs>=this.pauseMs){this.fired=true;return true;}
      }
    }
    return false;
  }
}
