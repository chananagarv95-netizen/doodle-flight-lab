// Optional rotor hum: one filtered sawtooth whose pitch and level follow the leader's speed.
let ctx: AudioContext | null = null
let osc: OscillatorNode
let gain: GainNode

export function setAudio(on: boolean) {
  if (on && !ctx) {
    ctx = new AudioContext()
    osc = ctx.createOscillator()
    osc.type = 'sawtooth'
    const lp = ctx.createBiquadFilter()
    lp.type = 'lowpass'
    lp.frequency.value = 700
    gain = ctx.createGain()
    gain.gain.value = 0
    osc.connect(lp).connect(gain).connect(ctx.destination)
    osc.start()
  }
  if (ctx) void (on ? ctx.resume() : ctx.suspend())
}

export function updateAudio(speed: number, active: boolean) {
  if (!ctx || ctx.state !== 'running') return
  const t = ctx.currentTime
  osc.frequency.setTargetAtTime(95 + speed * 6, t, 0.15)
  gain.gain.setTargetAtTime(active ? 0.035 + speed * 0.002 : 0, t, 0.2)
}
