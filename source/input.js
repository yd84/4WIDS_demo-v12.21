// Advance the reverse dwell in simulation time. Watch the external controller in wall time.
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const neutral = () => ({ throttle: 0, brake: 0, steer: 0, direction: 1 });

export class DriverInput {
  keys = new Set();
  frame = null;
  deadline = 0;
  reverse = false;
  dwell = 0;
  setKey(key, pressed) {
    if (!['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(key)) return false;
    if (pressed) this.keys.add(key);
    else this.keys.delete(key);
    if (!this.keys.has('ArrowDown') || this.keys.has('ArrowUp')) this.resetReverse();
    return true;
  }
  resetReverse() { this.reverse = false; this.dwell = 0; }
  release() { this.frame = null; this.deadline = 0; this.resetReverse(); }
  clear() { this.release(); this.keys.clear(); }
  submit(data, now) {
    if (!data || data.valid !== true || ![data.throttle,data.brake,data.steer].every(Number.isFinite)
        || ![1,-1].includes(data.direction)) {
      this.release();
      return false;
    }
    this.resetReverse();
    this.frame = { throttle: clamp(data.throttle,0,1), brake: clamp(data.brake,0,1),
      steer: clamp(data.steer,-1,1), direction: data.direction };
    if (this.frame.brake > 0) this.frame.throttle = 0;
    this.deadline = now + 220;
    return true;
  }
  read(u, dt, now, pad=null) {
    if (this.frame && now <= this.deadline) return this.frame;
    if (this.frame) this.release();
    const cmd = neutral();
    const up = pad ? pad.up : Number(this.keys.has('ArrowUp'));
    const down = pad ? pad.down : Number(this.keys.has('ArrowDown'));
    cmd.steer = pad ? pad.steer : Number(this.keys.has('ArrowLeft')) - Number(this.keys.has('ArrowRight'));
    if(!down || up)this.resetReverse();
    if (up && down) cmd.brake = down;
    else if (up) {
      if (u < -0.12) cmd.brake = up;
      else cmd.throttle = up;
    } else if (down) {
      if (!this.reverse) {
        this.dwell = Math.abs(u) < 0.12 ? this.dwell + dt : 0;
        this.reverse = this.dwell >= 0.48;
      }
      if (this.reverse) { cmd.direction = -1; cmd.throttle = pad ? down : 0.58; }
      else cmd.brake = down;
    }
    return cmd;
  }
}
