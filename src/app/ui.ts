import type { AppSettings, MissionMode } from './settings';
import { RATE_PRESET_LABELS } from './settings';
import { RATE_PRESETS, type RatePresetName, type RatesConfig } from '../sim/types';
import type { MissionResult } from './missions';
import type { InputFrame } from '../input/input';
import { CONTROLLER_CHEATSHEET } from '../input/gamepads';

export interface UICallbacks {
  onStart: () => void;
  onModeSelect: (mode: MissionMode) => void;
  onOpenSettings: () => void;
  onCloseSettings: () => void;
  onSettingsChange: (patch: Partial<AppSettings>) => void;
  onRecordToggle: () => void;
  onExport: () => void;
  onReplay: () => void;
  onNextRun: () => void;
  onFreeFlight: () => void;
}

const MODE_COPY: Record<MissionMode, { name: string; desc: string }> = {
  free: { name: 'Free Flight', desc: 'Open valley. Tune rates, test the sticks, no clock.' },
  intercept: { name: 'Target Intercept', desc: 'Hunt the convoy. Dive close for a bigger split.' },
  gates: { name: 'Slalom Gates', desc: 'Eight tactical gates. Clean lines, fast splits.' },
};

const THROTTLE_NOTES: Record<string, string> = {
  spring:
    '<b>Spring hover.</b> Left stick centre is calibrated to hover thrust. Push up to climb, pull down to descend and cut.',
  trigger:
    '<b>Trigger throttle.</b> R2 is analog throttle. L2 applies airbrake / reverse cut. Right stick controls roll and pitch.',
  radio:
    '<b>Radio Mode 2.</b> Bottom of the left stick is 0%, top is 100%. For non-centring USB FPV radios.',
};

function rateAxisHtml(axis: 'roll' | 'pitch' | 'yaw', label: string): string {
  return `
    <div class="rate-axis">
      <div class="rate-axis-head"><span>${label}</span><span>DEG / SEC</span></div>
      <div class="control-row">
        <label>Centre sens</label>
        <input type="range" min="20" max="500" step="5" data-rate-axis="${axis}" data-rate-field="centerSensitivity" />
        <span class="readout" data-rate-readout="${axis}.centerSensitivity"></span>
      </div>
      <div class="control-row">
        <label>Max rate</label>
        <input type="range" min="80" max="1600" step="10" data-rate-axis="${axis}" data-rate-field="maxRate" />
        <span class="readout" data-rate-readout="${axis}.maxRate"></span>
      </div>
      <div class="control-row">
        <label>Expo</label>
        <input type="range" min="0" max="100" step="1" data-rate-axis="${axis}" data-rate-field="expo" />
        <span class="readout" data-rate-readout="${axis}.expo"></span>
      </div>
    </div>
  `;
}

function axisRowsHtml(): string {
  const rows = [
    ['thr', 'THR'],
    ['roll', 'ROLL'],
    ['pitch', 'PIT'],
    ['yaw', 'YAW'],
  ];
  return rows
    .map(
      ([key, label]) => `
      <div class="axis-row" data-axis-row="${key}">
        <span>${label}</span>
        <div class="axis-track">
          <span class="zero"></span>
          <span class="axis-fill raw" data-axis-raw="${key}"></span>
          <span class="axis-fill" data-axis-fill="${key}"></span>
        </div>
        <span class="axis-val" data-axis-val="${key}">0.00</span>
      </div>
    `,
    )
    .join('');
}

export class UI {
  private root: HTMLElement;
  private callbacks: UICallbacks;
  private settings: AppSettings;
  private startupOpen = true;
  private settingsOpen = false;
  private resultOpen = false;
  private started = false;
  private toastTimer = 0;
  private lastControllerLabel = '';
  private canvasEls: HTMLCanvasElement[] = [];
  private recPill: HTMLButtonElement;
  private recLabel: HTMLElement;
  private toastEl: HTMLElement;
  private osdCanvas: HTMLCanvasElement | null;

  constructor(
    root: HTMLElement,
    hud: { recPill: HTMLButtonElement; recLabel: HTMLElement; toast: HTMLElement },
    osdCanvas: HTMLCanvasElement | null,
    settings: AppSettings,
    callbacks: UICallbacks,
  ) {
    this.root = root;
    this.callbacks = callbacks;
    this.settings = settings;
    this.recPill = hud.recPill;
    this.recLabel = hud.recLabel;
    this.toastEl = hud.toast;
    this.osdCanvas = osdCanvas;
    this.root.innerHTML = this.template();
    this.canvasEls = Array.from(this.root.querySelectorAll<HTMLCanvasElement>('.stick-canvas'));
    this.bind();
    this.refresh(settings);
    this.updateHudVisibility();
  }

  private template(): string {
    return `
      <div class="overlay startup visible" id="startup">
        <div class="startup-grid">
          <section class="hero glass">
            <div class="eyebrow">ENDER // PHASE 1 — PLAYABLE FLIGHT ARENA</div>
            <h1>FPV<br/>Arena</h1>
            <p class="hero-sub">Tactical valley · 5-inch quad · analog VTX</p>
            <p class="lede">
              A 500 Hz six-degree-of-freedom quadrotor with Betaflight rates, four real motors,
              battery sag and a live analog video link. Plug in a <strong>DualShock 4</strong> or a
              USB FPV radio, arm, and fly the valley.
            </p>
            <div class="mode-grid" id="mode-grid">
              ${(['free', 'intercept', 'gates'] as MissionMode[])
                .map(
                  (mode, index) => `
                <button class="mode-card ${mode === this.settings.mission ? 'active' : ''}" data-mode="${mode}" type="button">
                  <span class="mode-no">0${index + 1}</span>
                  <span class="mode-name">${MODE_COPY[mode].name}</span>
                  <span class="mode-desc">${MODE_COPY[mode].desc}</span>
                </button>
              `,
                )
                .join('')}
            </div>
            <div class="hero-actions">
              <button class="btn btn-primary" id="launch" type="button">
                Enter the valley <span class="arrow">↗</span>
              </button>
              <button class="btn btn-ghost" id="open-settings" type="button">Flight config</button>
            </div>
            <div class="startup-status">
              <span><i class="status-dot"></i><b id="start-controller">KEYBOARD FALLBACK</b></span>
              <span>RATE <b id="start-rate">FREESTYLE</b></span>
              <span>VIDEO <b id="start-video">ANALOG VTX</b></span>
              <span>PHYSICS <b>500 HZ</b></span>
            </div>
          </section>
          <aside class="preflight glass">
            <div class="panel-head">
              <span>Pre-flight</span>
              <span class="tag" id="controller-tag">NO PAD</span>
            </div>
            <div class="stick-wrap">
              <canvas class="stick-canvas" width="720" height="300" aria-label="Stick visualiser"></canvas>
            </div>
            <div class="axis-list" id="axis-list-start">${axisRowsHtml()}</div>
            <div class="cheatsheet" id="cheat-sheet">
              ${CONTROLLER_CHEATSHEET.slice(0, 6)
                .map(([key, action]) => `<div class="cheat-row"><span>${key}</span><span>${action}</span></div>`)
                .join('')}
              <div class="cheat-row"><span>SPACE / R</span><span>Arm · reset</span></div>
              <div class="cheat-row"><span>WASD + ARROWS</span><span>Keyboard fallback</span></div>
            </div>
            <p class="preflight-note">
              DualShock 4 users get <b>spring-hover throttle</b> automatically. USB radios switch to
              true Mode 2. Every mapping and curve is editable in flight config.
            </p>
          </aside>
        </div>
      </div>

      <div class="overlay settings-overlay" id="settings">
        <div class="settings-panel">
          <header class="settings-head">
            <div>
              <h2>Flight Config</h2>
              <span class="sub">LIVE TUNING · PAUSES SIMULATION</span>
            </div>
            <button class="close-btn" id="close-settings" type="button" aria-label="Close settings">×</button>
          </header>
          <div class="settings-scroll">
            <section class="section">
              <div class="section-head"><h3>Live input</h3><span class="hint">RAW / SHAPED</span></div>
              <div class="stick-wrap">
                <canvas class="stick-canvas" width="720" height="300" aria-label="Stick calibration visualiser"></canvas>
              </div>
              <div class="axis-list" style="margin-top: 12px">${axisRowsHtml()}</div>
              <div class="panel-head" style="margin-top: 14px; padding-bottom: 8px; border-bottom: 0">
                <span id="settings-controller">KEYBOARD</span>
                <span class="tag" id="settings-throttle">SPRING HOVER</span>
              </div>
            </section>

            <section class="section">
              <div class="section-head"><h3>Betaflight actual rates</h3><span class="hint">DEG / SEC</span></div>
              <div class="preset-row" id="preset-row">
                ${(Object.keys(RATE_PRESETS) as RatePresetName[])
                  .map(
                    (name) =>
                      `<button class="preset-btn" type="button" data-preset="${name}">${RATE_PRESET_LABELS[name]}</button>`,
                  )
                  .join('')}
              </div>
              <div class="rate-grid">
                ${rateAxisHtml('roll', 'Roll')}
                ${rateAxisHtml('pitch', 'Pitch')}
                ${rateAxisHtml('yaw', 'Yaw')}
              </div>
            </section>

            <section class="section">
              <div class="section-head"><h3>Camera & video</h3><span class="hint">FPV FEED</span></div>
              <div class="control-row">
                <label>Camera uptilt</label>
                <input type="range" min="15" max="45" step="1" data-setting="uptilt" />
                <span class="readout" data-readout-for="uptilt"></span>
              </div>
              <div class="control-row">
                <label>Horizontal FOV</label>
                <input type="range" min="120" max="150" step="1" data-setting="hFov" />
                <span class="readout" data-readout-for="hFov"></span>
              </div>
              <div class="control-row">
                <label>Video feed</label>
                <div class="segmented" data-segment="video">
                  <button type="button" data-seg-setting="video" data-seg-value="ANALOG">Analog VTX</button>
                  <button type="button" data-seg-setting="video" data-seg-value="DIGITAL">Digital HD</button>
                </div>
                <span></span>
              </div>
            </section>

            <section class="section">
              <div class="section-head"><h3>Mission</h3><span class="hint">INSTANT SWITCH</span></div>
              <div class="preset-row" id="mission-row">
                <button class="preset-btn" type="button" data-mode="free">Free flight</button>
                <button class="preset-btn" type="button" data-mode="intercept">Target intercept</button>
                <button class="preset-btn" type="button" data-mode="gates">Slalom gates</button>
              </div>
            </section>

            <section class="section">
              <div class="section-head"><h3>Controller</h3><span class="hint">DUALSHOCK 4 / RADIO / KEYS</span></div>
              <div class="control-row">
                <label>Throttle mode</label>
                <div class="segmented" data-segment="throttleMode">
                  <button type="button" data-seg-setting="throttleMode" data-seg-value="spring">Spring</button>
                  <button type="button" data-seg-setting="throttleMode" data-seg-value="trigger">Trigger</button>
                  <button type="button" data-seg-setting="throttleMode" data-seg-value="radio">Mode 2</button>
                </div>
                <span></span>
              </div>
              <p class="throttle-note" id="throttle-mode-note"></p>
              <div class="control-row">
                <label>Roll deadzone</label>
                <input type="range" min="0" max="0.25" step="0.005" data-setting="deadzoneRoll" />
                <span class="readout" data-readout-for="deadzoneRoll"></span>
              </div>
              <div class="control-row">
                <label>Pitch deadzone</label>
                <input type="range" min="0" max="0.25" step="0.005" data-setting="deadzonePitch" />
                <span class="readout" data-readout-for="deadzonePitch"></span>
              </div>
              <div class="control-row">
                <label>Yaw deadzone</label>
                <input type="range" min="0" max="0.25" step="0.005" data-setting="deadzoneYaw" />
                <span class="readout" data-readout-for="deadzoneYaw"></span>
              </div>
              <div class="toggle-row"><span>Invert roll</span><span class="switch" data-bool="invertRoll"></span></div>
              <div class="toggle-row"><span>Invert pitch</span><span class="switch" data-bool="invertPitch"></span></div>
              <div class="toggle-row"><span>Invert yaw</span><span class="switch" data-bool="invertYaw"></span></div>
              <div class="cheatsheet" style="margin-top: 14px">
                ${CONTROLLER_CHEATSHEET.map(([key, action]) => `<div class="cheat-row"><span>${key}</span><span>${action}</span></div>`).join('')}
                <div class="cheat-row"><span>SPACE / R / F / V</span><span>Arm · reset · mode · video</span></div>
              </div>
            </section>

            <section class="section">
              <div class="section-head"><h3>Airframe & atmosphere</h3><span class="hint">LIVE PLANT</span></div>
              <div class="control-row">
                <label>Battery</label>
                <div class="segmented" data-segment="batteryCells">
                  <button type="button" data-seg-setting="batteryCells" data-seg-value="6">6S</button>
                  <button type="button" data-seg-setting="batteryCells" data-seg-value="4">4S</button>
                </div>
                <span></span>
              </div>
              <div class="control-row">
                <label>Wind</label>
                <input type="range" min="0" max="3" step="0.1" data-setting="windStrength" />
                <span class="readout" data-readout-for="windStrength"></span>
              </div>
              <div class="control-row">
                <label>Wind direction</label>
                <input type="range" min="0" max="360" step="1" data-setting="windDirection" />
                <span class="readout" data-readout-for="windDirection"></span>
              </div>
              <div class="control-row">
                <label>Gusts</label>
                <input type="range" min="0" max="3" step="0.1" data-setting="gustStrength" />
                <span class="readout" data-readout-for="gustStrength"></span>
              </div>
              <div class="control-row">
                <label>Propwash</label>
                <input type="range" min="0" max="2" step="0.05" data-setting="propwash" />
                <span class="readout" data-readout-for="propwash"></span>
              </div>
            </section>

            <section class="section">
              <div class="section-head"><h3>Audio & telemetry</h3><span class="hint">PHASE 2 READY</span></div>
              <div class="control-row">
                <label>Master volume</label>
                <input type="range" min="0" max="1" step="0.01" data-setting="volume" />
                <span class="readout" data-readout-for="volume"></span>
              </div>
              <div class="toggle-row"><span>Mute motors</span><span class="switch" data-bool="muted"></span></div>
              <div class="control-row" style="grid-template-columns: 1fr auto auto; gap: 8px">
                <label>Episode recorder</label>
                <button class="btn btn-ghost btn-small" id="record-btn" type="button">REC</button>
                <button class="btn btn-ghost btn-small" id="export-btn" type="button">Export .jsonl</button>
              </div>
              <p class="throttle-note" id="telemetry-meta">0 samples · 100 Hz capture</p>
            </section>

            <section class="section">
              <div class="section-head"><h3>Flight modes</h3><span class="hint">SAFETY</span></div>
              <div class="throttle-note" style="border-color: rgba(111,240,208,0.35); background: rgba(111,240,208,0.04)">
                <b>Acro</b> is true FPV rate control. <b>Angle</b> self-levels and is the training mode.
                Toggle with <b>Square</b> or <b>F</b>. Reset instantly with <b>Triangle</b>, <b>Options</b> or <b>R</b>.
              </div>
            </section>
          </div>
          <footer class="settings-footer">
            <span>Settings save automatically</span>
            <span><kbd>TAB</kbd> / <kbd>ESC</kbd> to resume</span>
          </footer>
        </div>
      </div>

      <div class="overlay result-overlay" id="result">
        <div class="result-card glass">
          <div class="result-eyebrow" id="result-eyebrow">RUN COMPLETE</div>
          <h2 id="result-title">CONVOY NEUTRALISED</h2>
          <div class="result-score" id="result-score">0</div>
          <div class="result-score-label">Score</div>
          <div class="result-stats" id="result-stats"></div>
          <div class="result-actions">
            <button class="btn btn-ghost" id="replay-btn" type="button">Replay</button>
            <button class="btn btn-primary" id="next-btn" type="button">Next run</button>
            <button class="btn btn-ghost" id="free-btn" type="button">Free flight</button>
          </div>
        </div>
      </div>
    `;
  }

  private bind(): void {
    const $ = <T extends HTMLElement>(selector: string): T => {
      const el = this.root.querySelector<T>(selector);
      if (!el) throw new Error(`UI element missing: ${selector}`);
      return el;
    };

    $('#launch').addEventListener('click', () => this.callbacks.onStart());
    $('#open-settings').addEventListener('click', () => this.callbacks.onOpenSettings());
    $('#close-settings').addEventListener('click', () => this.callbacks.onCloseSettings());
    $('#record-btn').addEventListener('click', () => this.callbacks.onRecordToggle());
    $('#export-btn').addEventListener('click', () => this.callbacks.onExport());
    $('#replay-btn').addEventListener('click', () => this.callbacks.onReplay());
    $('#next-btn').addEventListener('click', () => this.callbacks.onNextRun());
    $('#free-btn').addEventListener('click', () => this.callbacks.onFreeFlight());
    this.recPill.addEventListener('click', () => this.callbacks.onRecordToggle());

    this.root.querySelectorAll<HTMLButtonElement>('[data-mode]').forEach((button) => {
      button.addEventListener('click', () => {
        const mode = button.dataset.mode as MissionMode;
        this.callbacks.onModeSelect(mode);
      });
    });
    this.root.querySelectorAll<HTMLButtonElement>('[data-preset]').forEach((button) => {
      button.addEventListener('click', () => {
        const name = button.dataset.preset as RatePresetName;
        this.callbacks.onSettingsChange({ preset: name, rates: structuredClone(RATE_PRESETS[name]) });
      });
    });
    this.root.querySelectorAll<HTMLInputElement>('[data-rate-axis]').forEach((input) => {
      input.addEventListener('input', () => this.emitRates());
    });
    this.root.querySelectorAll<HTMLInputElement>('[data-setting]').forEach((input) => {
      input.addEventListener('input', () => {
        const key = input.dataset.setting as keyof AppSettings;
        const raw = Number(input.value);
        this.callbacks.onSettingsChange({ [key]: raw } as Partial<AppSettings>);
      });
    });
    this.root.querySelectorAll<HTMLButtonElement>('[data-seg-setting]').forEach((button) => {
      button.addEventListener('click', () => {
        const key = button.dataset.segSetting as keyof AppSettings;
        const raw = button.dataset.segValue ?? '';
        const value = key === 'batteryCells' ? (Number(raw) as 4 | 6) : raw;
        this.callbacks.onSettingsChange({ [key]: value } as Partial<AppSettings>);
      });
    });
    this.root.querySelectorAll<HTMLElement>('[data-bool]').forEach((toggle) => {
      toggle.addEventListener('click', () => {
        const key = toggle.dataset.bool as keyof AppSettings;
        const current = Boolean(this.settings[key]);
        this.callbacks.onSettingsChange({ [key]: !current } as Partial<AppSettings>);
      });
    });
  }

  private emitRates(): void {
    const rates: RatesConfig = structuredClone(this.settings.rates);
    this.root.querySelectorAll<HTMLInputElement>('[data-rate-axis]').forEach((input) => {
      const axis = input.dataset.rateAxis as 'roll' | 'pitch' | 'yaw';
      const field = input.dataset.rateField as 'centerSensitivity' | 'maxRate' | 'expo';
      rates[axis][field] = Number(input.value);
    });
    this.callbacks.onSettingsChange({ rates });
  }

  refresh(settings: AppSettings): void {
    this.settings = settings;
    this.root.querySelectorAll<HTMLInputElement>('[data-setting]').forEach((input) => {
      const key = input.dataset.setting as keyof AppSettings;
      const value = settings[key];
      if (typeof value === 'number') input.value = String(value);
    });
    this.root.querySelectorAll<HTMLInputElement>('[data-rate-axis]').forEach((input) => {
      const axis = input.dataset.rateAxis as 'roll' | 'pitch' | 'yaw';
      const field = input.dataset.rateField as 'centerSensitivity' | 'maxRate' | 'expo';
      input.value = String(settings.rates[axis][field]);
    });
    this.root.querySelectorAll<HTMLElement>('[data-rate-readout]').forEach((el) => {
      const [axis, field] = (el.dataset.rateReadout ?? '').split('.') as ['roll' | 'pitch' | 'yaw', 'centerSensitivity' | 'maxRate' | 'expo'];
      el.textContent = String(Math.round(settings.rates[axis][field]));
    });
    this.root.querySelectorAll<HTMLElement>('[data-readout-for]').forEach((el) => {
      const key = el.dataset.readoutFor ?? '';
      const value = settings[key as keyof AppSettings];
      if (typeof value !== 'number') return;
      if (key === 'uptilt' || key === 'hFov' || key === 'windDirection') el.textContent = `${Math.round(value)}°`;
      else if (key === 'windStrength' || key === 'gustStrength' || key === 'propwash') el.textContent = `${value.toFixed(1)}×`;
      else if (key === 'volume') el.textContent = `${Math.round(value * 100)}%`;
      else if (key.startsWith('deadzone')) el.textContent = value.toFixed(3);
      else el.textContent = String(value);
    });
    this.root.querySelectorAll<HTMLElement>('[data-bool]').forEach((el) => {
      const key = el.dataset.bool as keyof AppSettings;
      el.classList.toggle('on', Boolean(settings[key]));
    });
    this.root.querySelectorAll<HTMLElement>('[data-segment]').forEach((segment) => {
      const key = segment.dataset.segment ?? '';
      const value = String(settings[key as keyof AppSettings] ?? '');
      segment.querySelectorAll<HTMLButtonElement>('[data-seg-value]').forEach((button) => {
        button.classList.toggle('active', button.dataset.segValue === value);
      });
    });
    const matchingPreset = (Object.keys(RATE_PRESETS) as RatePresetName[]).find((name) => {
      const preset = RATE_PRESETS[name];
      return (['roll', 'pitch', 'yaw'] as const).every((axis) =>
        (['centerSensitivity', 'maxRate', 'expo'] as const).every(
          (field) => Math.abs(preset[axis][field] - settings.rates[axis][field]) < 0.1,
        ),
      );
    });
    this.root.querySelectorAll<HTMLButtonElement>('[data-preset]').forEach((button) => {
      button.classList.toggle('active', button.dataset.preset === matchingPreset);
    });
    this.root.querySelectorAll<HTMLElement>('[data-mode]').forEach((button) => {
      button.classList.toggle('active', button.dataset.mode === settings.mission);
    });
    const note = this.root.querySelector('#throttle-mode-note');
    if (note) note.innerHTML = THROTTLE_NOTES[settings.throttleMode] ?? '';
    const startRate = this.root.querySelector('#start-rate');
    if (startRate) startRate.textContent = matchingPreset ? RATE_PRESET_LABELS[matchingPreset].toUpperCase() : 'CUSTOM';
    const startVideo = this.root.querySelector('#start-video');
    if (startVideo) startVideo.textContent = settings.video === 'ANALOG' ? 'ANALOG VTX' : 'DIGITAL HD';
  }

  private updateHudVisibility(): void {
    const blocking = this.startupOpen || this.settingsOpen || this.resultOpen;
    this.recPill.classList.toggle('visible', this.started && !blocking);
    if (this.osdCanvas) this.osdCanvas.style.opacity = !this.started || blocking ? '0' : '1';
  }

  setStarted(started: boolean): void {
    this.started = started;
    this.startupOpen = false;
    this.root.querySelector('#startup')?.classList.remove('visible');
    this.updateHudVisibility();
  }

  showStartup(): void {
    this.startupOpen = true;
    this.root.querySelector('#startup')?.classList.add('visible');
    this.updateHudVisibility();
  }

  openSettings(): void {
    this.settingsOpen = true;
    this.root.querySelector('#settings')?.classList.add('visible');
    this.refresh(this.settings);
    this.updateHudVisibility();
  }

  closeSettings(): void {
    this.settingsOpen = false;
    this.root.querySelector('#settings')?.classList.remove('visible');
    this.updateHudVisibility();
  }

  showResult(result: MissionResult, canReplay: boolean): void {
    this.resultOpen = true;
    const title = this.root.querySelector('#result-title');
    if (title) title.textContent = result.title;
    const eyebrow = this.root.querySelector('#result-eyebrow');
    if (eyebrow) eyebrow.textContent = result.success ? 'OBJECTIVE COMPLETE' : 'RUN TERMINATED';
    const score = this.root.querySelector('#result-score');
    if (score) score.textContent = result.score.toLocaleString('en-US');
    const stats = this.root.querySelector('#result-stats');
    if (stats) {
      stats.innerHTML = result.stats
        .map((stat) => `<div class="result-stat"><span>${stat.label}</span><b>${stat.value}</b></div>`)
        .join('');
    }
    const replay = this.root.querySelector<HTMLButtonElement>('#replay-btn');
    if (replay) {
      replay.disabled = !canReplay;
      replay.style.opacity = canReplay ? '1' : '0.35';
    }
    this.root.querySelector('#result')?.classList.add('visible');
    this.updateHudVisibility();
  }

  hideResult(): void {
    this.resultOpen = false;
    this.root.querySelector('#result')?.classList.remove('visible');
    this.updateHudVisibility();
  }

  setInput(frame: InputFrame): void {
    const controllerLabel = frame.connected
      ? frame.gamepadId.replace(/\(.*?\)/g, '').trim().slice(0, 34) || 'GAMEPAD'
      : 'KEYBOARD FALLBACK';
    if (controllerLabel !== this.lastControllerLabel) {
      this.lastControllerLabel = controllerLabel;
      const tag = this.root.querySelector('#controller-tag');
      if (tag) tag.textContent = frame.connected ? frame.profile.toUpperCase() : 'KEYBOARD';
      const start = this.root.querySelector('#start-controller');
      if (start) start.textContent = controllerLabel.toUpperCase();
      const settingsController = this.root.querySelector('#settings-controller');
      if (settingsController) settingsController.textContent = controllerLabel.toUpperCase();
      const startDot = this.root.querySelector('#startup .status-dot');
      if (startDot) startDot.classList.toggle('warn', !frame.connected);
    }
    const modeLabel = frame.throttleMode === 'spring' ? 'SPRING HOVER' : frame.throttleMode === 'trigger' ? 'TRIGGER THROTTLE' : 'RADIO MODE 2';
    const throttleTag = this.root.querySelector('#settings-throttle');
    if (throttleTag && throttleTag.textContent !== modeLabel) throttleTag.textContent = modeLabel;

    if (this.settingsOpen || this.startupOpen) {
      this.updateAxes(frame);
      for (const canvas of this.canvasEls) this.drawSticks(canvas, frame);
    }
  }

  private updateAxes(frame: InputFrame): void {
    const values: Record<string, { raw: number; shaped: number; bipolar: boolean }> = {
      thr: { raw: frame.rawThrottle, shaped: frame.throttle, bipolar: false },
      roll: { raw: frame.rawRoll, shaped: frame.roll, bipolar: true },
      pitch: { raw: frame.rawPitch, shaped: frame.pitch, bipolar: true },
      yaw: { raw: frame.rawYaw, shaped: frame.yaw, bipolar: true },
    };
    this.root.querySelectorAll<HTMLElement>('[data-axis-row]').forEach((row) => {
      const key = row.dataset.axisRow ?? '';
      const value = values[key];
      if (!value) return;
      const shapedEl = row.querySelector<HTMLElement>('[data-axis-fill]');
      const rawEl = row.querySelector<HTMLElement>('[data-axis-raw]');
      const valEl = row.querySelector<HTMLElement>('[data-axis-val]');
      if (value.bipolar) {
        const center = 50;
        const shaped = value.shaped * 50;
        if (shapedEl) {
          shapedEl.style.left = `${Math.min(center, center + shaped)}%`;
          shapedEl.style.width = `${Math.abs(shaped)}%`;
        }
        const raw = value.raw * 50;
        if (rawEl) {
          rawEl.style.left = `${Math.min(center, center + raw)}%`;
          rawEl.style.width = `${Math.abs(raw)}%`;
        }
        if (valEl) valEl.textContent = `${value.shaped >= 0 ? '+' : ''}${value.shaped.toFixed(2)} · ${value.raw >= 0 ? '+' : ''}${value.raw.toFixed(2)}`;
      } else {
        if (shapedEl) {
          shapedEl.style.left = '0%';
          shapedEl.style.width = `${value.shaped * 100}%`;
        }
        if (rawEl) {
          rawEl.style.left = '0%';
          rawEl.style.width = `${value.raw * 100}%`;
        }
        if (valEl) valEl.textContent = `${Math.round(value.shaped * 100)}% · ${Math.round(value.raw * 100)}%`;
      }
    });
  }

  private drawSticks(canvas: HTMLCanvasElement, frame: InputFrame): void {
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const w = canvas.width;
    const h = canvas.height;
    ctx.clearRect(0, 0, w, h);
    const boxSize = Math.min(h - 30, 240);
    const top = (h - boxSize) / 2;
    const leftX = w * 0.14;
    const rightX = w * 0.61;
    const drawBox = (x: number, label: string, sub: string): void => {
      ctx.strokeStyle = 'rgba(190,230,215,0.16)';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(x, top, boxSize, boxSize);
      ctx.strokeStyle = 'rgba(190,230,215,0.07)';
      ctx.beginPath();
      ctx.moveTo(x + boxSize / 2, top);
      ctx.lineTo(x + boxSize / 2, top + boxSize);
      ctx.moveTo(x, top + boxSize / 2);
      ctx.lineTo(x + boxSize, top + boxSize / 2);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(190,230,215,0.12)';
      ctx.beginPath();
      ctx.arc(x + boxSize / 2, top + boxSize / 2, boxSize * 0.38, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = 'rgba(230,245,238,0.55)';
      ctx.font = '600 16px "SFMono-Regular", Menlo, monospace';
      ctx.fillText(label, x + 4, top - 10);
      ctx.fillStyle = 'rgba(140,160,154,0.6)';
      ctx.font = '500 11px "SFMono-Regular", Menlo, monospace';
      ctx.fillText(sub, x + boxSize - ctx.measureText(sub).width - 2, top - 10);
    };
    drawBox(leftX, 'LEFT', frame.throttleMode === 'radio' ? 'YAW / THR' : 'YAW / HOVER');
    drawBox(rightX, 'RIGHT', 'ROLL / PITCH');

    const plot = (x: number, y: number, colour: string, radius: number, ghost: boolean): void => {
      ctx.beginPath();
      ctx.arc(x, y, radius, 0, Math.PI * 2);
      ctx.fillStyle = colour;
      if (ghost) {
        ctx.strokeStyle = colour;
        ctx.lineWidth = 1.4;
        ctx.stroke();
      } else {
        ctx.fill();
        ctx.strokeStyle = 'rgba(0,0,0,0.5)';
        ctx.lineWidth = 1;
        ctx.stroke();
      }
    };

    const inset = 13;
    const scale = (boxSize - inset * 2) / 2;
    const lx = leftX + boxSize / 2 + frame.yaw * scale;
    const ly = top + boxSize - inset - frame.throttle * (boxSize - inset * 2);
    const lrx = leftX + boxSize / 2 + frame.rawYaw * scale;
    const lry = top + boxSize - inset - frame.rawThrottle * (boxSize - inset * 2);
    plot(lrx, lry, 'rgba(230,245,238,0.3)', 5, true);
    plot(lx, ly, '#6ff0d0', 7, false);

    const rx = rightX + boxSize / 2 + frame.roll * scale;
    const ry = top + boxSize / 2 - frame.pitch * scale;
    const rrx = rightX + boxSize / 2 + frame.rawRoll * scale;
    const rry = top + boxSize / 2 - frame.rawPitch * scale;
    plot(rrx, rry, 'rgba(230,245,238,0.3)', 5, true);
    plot(rx, ry, '#ffb35c', 7, false);

    ctx.fillStyle = 'rgba(140,160,154,0.55)';
    ctx.font = '500 11px "SFMono-Regular", Menlo, monospace';
    ctx.fillText(
      frame.connected ? frame.profile.toUpperCase() : 'KEYBOARD',
      leftX,
      top + boxSize + 20,
    );
    ctx.fillText(
      frame.throttleMode.toUpperCase(),
      rightX,
      top + boxSize + 20,
    );
  }

  setRecording(recording: boolean, seconds: number): void {
    this.recPill.classList.toggle('recording', recording);
    const label = recording ? `REC ${formatClock(seconds)}` : 'REC';
    if (this.recLabel.textContent !== label) this.recLabel.textContent = label;
    const recBtn = this.root.querySelector('#record-btn');
    if (recBtn) recBtn.textContent = recording ? 'Stop · REC' : 'REC';
  }

  setTelemetry(count: number, seconds: number): void {
    const meta = this.root.querySelector('#telemetry-meta');
    if (meta) meta.textContent = `${count.toLocaleString('en-US')} samples · ${formatClock(seconds)} · 100 Hz capture`;
  }

  toast(message: string): void {
    this.toastEl.textContent = message;
    this.toastEl.classList.add('visible');
    window.clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => this.toastEl.classList.remove('visible'), 2400);
  }

  get blocking(): boolean {
    return this.startupOpen || this.settingsOpen || this.resultOpen;
  }

  get startupVisible(): boolean {
    return this.startupOpen;
  }

  get resultVisible(): boolean {
    return this.resultOpen;
  }

  get settingsVisible(): boolean {
    return this.settingsOpen;
  }
}

function formatClock(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  return `${Math.floor(s / 60)
    .toString()
    .padStart(2, '0')}:${(s % 60).toString().padStart(2, '0')}`;
}
