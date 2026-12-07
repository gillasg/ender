import type { QuadSnapshot } from '../sim/quad';
import type { ControlInput, VideoMode } from '../sim/types';
import { clamp } from '../sim/math';

export interface OsdMissionInfo {
  title: string;
  targetLabel: string;
  targetDistance: number;
  targetBearing: number;
  timer: number;
  score: number;
  gate: string;
  status: string;
}

export interface OsdData {
  snapshot: QuadSnapshot;
  sticks: ControlInput;
  lq: number;
  videoMode: VideoMode;
  uptilt: number;
  verticalFov: number;
  recording: boolean;
  recordSeconds: number;
  mission: OsdMissionInfo;
  flightTime: number;
  message: string | null;
  replay: boolean;
  fps: number;
}

const GREEN = '#b9ffcb';
const WHITE = '#f4f8ee';
const AMBER = '#ffc266';
const RED = '#ff7260';
const CYAN = '#8fe9ff';

function formatTime(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m.toString().padStart(2, '0')}:${r.toString().padStart(2, '0')}`;
}

/** Crisp Betaflight-inspired OSD rendered over the analog feed. */
export class Osd {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private width = 1;
  private height = 1;
  private dpr = 1;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('2D canvas unavailable');
    this.ctx = ctx;
    this.resize(window.innerWidth, window.innerHeight, window.devicePixelRatio);
  }

  resize(width: number, height: number, dpr: number): void {
    this.width = width;
    this.height = height;
    this.dpr = Math.min(dpr, 2);
    this.canvas.width = Math.round(width * this.dpr);
    this.canvas.height = Math.round(height * this.dpr);
    this.canvas.style.width = `${width}px`;
    this.canvas.style.height = `${height}px`;
  }

  private text(
    value: string,
    x: number,
    y: number,
    size: number,
    colour: string,
    align: CanvasTextAlign = 'left',
    weight = 700,
  ): void {
    const ctx = this.ctx;
    ctx.font = `${weight} ${size * (this.height / 900)}px "SFMono-Regular", "Menlo", "Consolas", monospace`;
    ctx.textAlign = align;
    ctx.textBaseline = 'middle';
    ctx.lineWidth = Math.max(3, size * 0.22) * (this.height / 900);
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.85)';
    ctx.fillStyle = colour;
    ctx.strokeText(value, x, y);
    ctx.fillText(value, x, y);
  }

  draw(data: OsdData): void {
    const ctx = this.ctx;
    const s = this.height / 900;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, this.width, this.height);
    const margin = 26 * s;
    const battery = data.snapshot.battery;
    const low = battery.perCell < 3.55;
    const critical = battery.perCell < 3.38;
    const batteryColour = critical ? RED : low ? AMBER : GREEN;

    // top-left stack
    this.text(`${battery.voltage.toFixed(1)}V`, margin, margin + 12 * s, 26, batteryColour);
    this.text(`${battery.perCell.toFixed(2)}V/C  ${battery.cells}S`, margin, margin + 36 * s, 13, batteryColour, 'left', 600);
    const barWidth = 116 * s;
    const barHeight = 5 * s;
    ctx.fillStyle = 'rgba(0,0,0,0.55)';
    ctx.fillRect(margin, margin + 50 * s, barWidth, barHeight);
    ctx.fillStyle = batteryColour;
    ctx.fillRect(margin, margin + 50 * s, barWidth * clamp(battery.soc, 0, 1), barHeight);
    this.text(`SAG ${battery.sag.toFixed(2)}V  DRAW ${battery.current.toFixed(0)}A`, margin, margin + 68 * s, 11, 'rgba(230,240,220,0.72)', 'left', 600);
    this.text(`FLIGHT ${formatTime(data.flightTime)}`, margin, margin + 92 * s, 14, WHITE);
    this.text(`THR ${Math.round(data.sticks.throttle * 100)}%`, margin, margin + 112 * s, 14, WHITE);

    // top-right stack
    const right = this.width - margin;
    this.text(data.snapshot.mode === 'ACRO' ? 'ACRO' : 'ANGLE', right, margin + 12 * s, 24, data.snapshot.mode === 'ACRO' ? CYAN : AMBER, 'right');
    this.text(data.videoMode === 'ANALOG' ? 'ANALOG VTX' : 'DIGITAL HD', right, margin + 36 * s, 12, 'rgba(220,235,225,0.8)', 'right', 600);
    const rssi = Math.round(-30 - (1 - data.lq / 100) * 58);
    this.text(`LQ ${Math.round(data.lq)}%  ${rssi}dBm`, right, margin + 58 * s, 15, data.lq < 35 ? RED : data.lq < 60 ? AMBER : GREEN, 'right');
    this.text(`ALT ${data.snapshot.altitude.toFixed(1)}M`, right, margin + 80 * s, 15, WHITE, 'right');
    this.text(`SPD ${Math.round(data.snapshot.airspeed)}KM/H`, right, margin + 100 * s, 15, WHITE, 'right');
    this.text(data.snapshot.armed ? 'ARMED' : 'DISARMED', right, margin + 120 * s, 12, data.snapshot.armed ? GREEN : AMBER, 'right', 600);

    // bottom-left stack
    const bottom = this.height - margin;
    this.text(`TILT ${Math.round(data.uptilt)}°`, margin, bottom - 42 * s, 12, 'rgba(230,240,225,0.8)', 'left', 600);
    this.text(data.snapshot.armed ? 'MOTORS LIVE' : 'MOTORS IDLE', margin, bottom - 22 * s, 12, data.snapshot.armed ? GREEN : 'rgba(230,240,225,0.55)', 'left', 600);
    if (data.recording) {
      const blink = Math.floor(data.recordSeconds * 2) % 2 === 0;
      if (blink) {
        ctx.beginPath();
        ctx.fillStyle = '#ff4438';
        ctx.arc(margin + 106 * s, bottom - 22 * s, 5 * s, 0, Math.PI * 2);
        ctx.fill();
      }
      this.text(`REC ${formatTime(data.recordSeconds)}`, margin + 118 * s, bottom - 22 * s, 12, '#ff9b90', 'left', 600);
    }

    // bottom-right mission block
    this.text(data.mission.title, right, bottom - 62 * s, 12, 'rgba(230,240,225,0.75)', 'right', 600);
    this.text(data.mission.targetLabel, right, bottom - 42 * s, 16, data.mission.targetLabel ? CYAN : 'rgba(230,240,225,0.6)', 'right');
    const missionTimer = formatTime(data.mission.timer);
    this.text(`T ${missionTimer}`, right, bottom - 22 * s, 15, WHITE, 'right');
    if (data.mission.score > 0) {
      this.text(`SCORE ${Math.round(data.mission.score)}`, right, bottom - 82 * s, 12, AMBER, 'right', 600);
    }

    this.drawAttitude(data, s);
    this.drawCrosshair(s);
    this.drawTargetArrow(data, s);
    this.drawWarnings(data, s);

    // subtle top/bottom framing marks, like an OSD grid
    ctx.strokeStyle = 'rgba(200,240,220,0.18)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(this.width / 2 - 8 * s, 10 * s);
    ctx.lineTo(this.width / 2 + 8 * s, 10 * s);
    ctx.moveTo(this.width / 2, 6 * s);
    ctx.lineTo(this.width / 2, 14 * s);
    ctx.stroke();
    this.text(`FPS ${Math.round(data.fps)}`, this.width / 2, 24 * s, 10, 'rgba(220,240,225,0.4)', 'center', 600);
  }

  private drawAttitude(data: OsdData, s: number): void {
    const ctx = this.ctx;
    const cx = this.width / 2;
    const cy = this.height / 2;
    const roll = (data.snapshot.attitude.roll * Math.PI) / 180;
    const cameraAngle = data.snapshot.attitude.pitch + data.uptilt;
    const halfV = (data.verticalFov * Math.PI) / 360;
    const project = (angleDeg: number): number => {
      const angle = (angleDeg * Math.PI) / 180;
      return (Math.tan(clamp(angle, -1.45, 1.45)) / Math.tan(halfV)) * (this.height / 2);
    };
    const halfWidth = this.width * 0.34;

    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(-roll);
    ctx.lineWidth = Math.max(1.4, 1.6 * s);
    ctx.strokeStyle = 'rgba(235,255,238,0.68)';
    ctx.fillStyle = 'rgba(235,255,238,0.75)';
    ctx.font = `600 ${11 * s}px "SFMono-Regular", "Menlo", monospace`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    const horizonY = project(cameraAngle);
    ctx.beginPath();
    ctx.moveTo(-halfWidth, horizonY);
    ctx.lineTo(-36 * s, horizonY);
    ctx.moveTo(36 * s, horizonY);
    ctx.lineTo(halfWidth, horizonY);
    ctx.stroke();

    for (let angle = -30; angle <= 30; angle += 10) {
      if (angle === 0) continue;
      const y = project(cameraAngle - angle);
      const width = angle % 20 === 0 ? 76 * s : 46 * s;
      ctx.beginPath();
      ctx.moveTo(-width - 22 * s, y);
      ctx.lineTo(-22 * s, y);
      ctx.moveTo(22 * s, y);
      ctx.lineTo(width + 22 * s, y);
      ctx.stroke();
      if (angle % 20 === 0) {
        ctx.fillText(`${Math.abs(angle)}`, -width - 34 * s, y);
        ctx.fillText(`${Math.abs(angle)}`, width + 34 * s, y);
      }
    }
    ctx.restore();

    // roll pointer arc
    ctx.save();
    ctx.translate(cx, cy);
    const radius = Math.min(this.width, this.height) * 0.2;
    ctx.strokeStyle = 'rgba(230,255,240,0.35)';
    ctx.lineWidth = 1.2 * s;
    ctx.beginPath();
    ctx.arc(0, 0, radius, -Math.PI * 0.78, -Math.PI * 0.22);
    ctx.stroke();
    for (let i = -3; i <= 3; i++) {
      const angle = (i * 0.16) - Math.PI / 2;
      const inner = radius - (i === 0 ? 9 : 5) * s;
      ctx.beginPath();
      ctx.moveTo(Math.cos(angle) * inner, Math.sin(angle) * inner);
      ctx.lineTo(Math.cos(angle) * radius, Math.sin(angle) * radius);
      ctx.stroke();
    }
    ctx.rotate(roll);
    ctx.fillStyle = CYAN;
    ctx.beginPath();
    ctx.moveTo(0, -radius + 1);
    ctx.lineTo(-5 * s, -radius + 11 * s);
    ctx.lineTo(5 * s, -radius + 11 * s);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  private drawCrosshair(s: number): void {
    const ctx = this.ctx;
    const cx = this.width / 2;
    const cy = this.height / 2;
    ctx.strokeStyle = 'rgba(240,255,242,0.85)';
    ctx.lineWidth = Math.max(1.2, 1.5 * s);
    ctx.beginPath();
    ctx.moveTo(cx - 13 * s, cy);
    ctx.lineTo(cx - 4 * s, cy);
    ctx.moveTo(cx + 4 * s, cy);
    ctx.lineTo(cx + 13 * s, cy);
    ctx.moveTo(cx, cy - 13 * s);
    ctx.lineTo(cx, cy - 4 * s);
    ctx.moveTo(cx, cy + 4 * s);
    ctx.lineTo(cx, cy + 13 * s);
    ctx.stroke();
    ctx.fillStyle = 'rgba(255,180,90,0.9)';
    ctx.beginPath();
    ctx.arc(cx, cy, 1.6 * s, 0, Math.PI * 2);
    ctx.fill();
  }

  private drawTargetArrow(data: OsdData, s: number): void {
    const ctx = this.ctx;
    const cx = this.width / 2;
    const cy = this.height / 2;
    const radius = Math.min(this.width, this.height) * 0.27;
    const bearing = data.mission.targetBearing;
    const angle = bearing - Math.PI / 2;
    const x = cx + Math.cos(angle) * radius;
    const y = cy + Math.sin(angle) * radius;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle + Math.PI / 2);
    ctx.fillStyle = data.mission.targetLabel ? 'rgba(120,230,255,0.9)' : 'rgba(255,255,255,0.25)';
    ctx.beginPath();
    ctx.moveTo(0, -8 * s);
    ctx.lineTo(7 * s, 6 * s);
    ctx.lineTo(0, 3 * s);
    ctx.lineTo(-7 * s, 6 * s);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
    if (data.mission.targetLabel) {
      this.text(
        `${Math.round(data.mission.targetDistance)}M`,
        cx + Math.cos(angle) * (radius + 20 * s),
        cy + Math.sin(angle) * (radius + 20 * s),
        10,
        CYAN,
        'center',
        600,
      );
    }
  }

  private drawWarnings(data: OsdData, s: number): void {
    const ctx = this.ctx;
    const cx = this.width / 2;
    const cy = this.height / 2;
    const lines: { text: string; colour: string }[] = [];
    if (data.replay) {
      lines.push({ text: 'REPLAY', colour: CYAN });
    } else if (data.snapshot.crashed) {
      lines.push({ text: 'CRASHED', colour: RED });
      lines.push({ text: 'TRIANGLE / R TO RESET', colour: WHITE });
    } else if (!data.snapshot.armed) {
      lines.push({ text: 'DISARMED', colour: AMBER });
      lines.push({ text: 'X / SPACE TO ARM', colour: 'rgba(240,250,240,0.75)' });
    }
    if (data.snapshot.battery.perCell < 3.4 && !data.snapshot.crashed) {
      lines.push({ text: 'LOW BATTERY', colour: RED });
    }
    if (data.message) {
      lines.push({ text: data.message, colour: AMBER });
    }
    lines.forEach((line, index) => {
      const y = cy + this.height * 0.18 + index * 22 * s;
      const blink = line.text === 'LOW BATTERY' && Math.floor(Date.now() / 300) % 2 === 0;
      if (blink) return;
      this.text(line.text, cx, y, index === 0 ? 18 : 12, line.colour, 'center');
    });
    if (!data.snapshot.armed && !data.snapshot.crashed) {
      ctx.strokeStyle = 'rgba(255,190,90,0.16)';
      ctx.setLineDash([6 * s, 6 * s]);
      ctx.strokeRect(this.width * 0.24, this.height * 0.24, this.width * 0.52, this.height * 0.52);
      ctx.setLineDash([]);
    }
  }
}
