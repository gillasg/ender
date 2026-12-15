Claude responded: I'll read the Ender repo first, so the audit rests on the actual code, then write the plan.
Checking the simulator repository before replying
Checking the simulator repository before replying

Checking the simulator repository before replying

I’ll read the Ender repo first, so the audit rests on the actual code, then write the plan. I’ll keep the shell work light.

Finalizing the platform and partner roadmap
Used Add repo, read 9 files, and 10 more steps

Used Add repo, read 9 files, and 10 more steps

I read the whole repo: about 5.8k lines of TypeScript in one commit from 2026-12-07. I read the physics kernel line by line, and ran and built nothing. Items marked (code) are verified in the source. Items marked (est.) are my estimates about real quads, from arithmetic or memory.

0. Four facts that shape the plan
Browser-native is not a moat. FPVSIM is already on Steam/Epic and in the browser, with Betaflight-style tuning, lap timing, leaderboards and DVR replay. ShramkoGSFPV is a free MIT-licensed browser sim that flies Gaussian-splat scenes with Betaflight rate curves. SITL Forge sells a DLC that swaps the built-in PID for real Betaflight firmware on a 1000 Hz physics model it says is calibrated against bench measurements. The browser gets you reach, not belief. 
FPVSIM Drone Simulator
 +3

“500 Hz” is not a flex. Real flight controllers run their gyro and PID loops at several kHz (est.). JS can integrate four motors at multi-kHz cheaply. Your real asset is that the kernel is pure TS and deterministic. That makes verified replays, classroom use and leaderboards nearly free.
The repo ships a vehicle-ramming mission (code). It has Target Intercept with “destroyed” convoy trucks, an “Aggressive Interceptor” rates preset and a “tactical valley”. Retailers, schools, app stores and payment processors will see that first, so replace it first.
There is no LICENSE file. That defaults to all rights reserved. Licensing also trades off against fidelity: Betaflight firmware is GPLv3 (my recollection, and I’m not a lawyer). A WASM Betaflight integration would push you toward GPL or open-core, so decide in week 1.
1. Technical audit
Airframe numbers
TWR is 4.4 (code). Hover is about 48% command. Real 5" 6S freestyle and race builds are far punchier, roughly 7–10:1 (est.). Punch-outs and flips will feel sluggish.
The arm geometry is wrong for 5" (code). armLength 0.118 m is used as the per-axis offset. That puts motor-to-motor diagonal at about 334 mm, a 7" frame, versus roughly 210–240 mm for 5". The inertias look 5"-ish. Roll authority works out to about 34,000 °/s² (my arithmetic). A long lever arm is compensating for weak thrust.
Drag is too high and isotropic (code). dragQuadratic 0.019 implies CdA ≈ 0.031 m², roughly 2–3× a 5" quad (est.). It is the same in every body direction. The comment says it was tuned to top out at 32 m/s, while real 5" quads go well past that.
There is one fixed airframe. There is no CG offset, no battery placement, and no mass that depends on the pack.
Flight controller
The PID loop runs at 500 Hz, the same as the plant (code). The D-term low-pass has τ = 12 ms, about 13 Hz. Betaflight’s dynamic D filtering sits around 75–150 Hz in recent defaults (est.). The gyro is perfect, with no noise, latency, vibration or filters, so filter and noise tuning can’t be learned here.
Most of the modern Betaflight feature set is missing. That covers feedforward, setpoint and RC smoothing, I-term relax, anti-gravity, TPA, D-min, dynamic idle, thrust linearization and throttle boost. It also covers yaw-spin recovery, failsafe, Horizon mode (horizonBlend exists but only ACRO/ANGLE are exposed) and crash-flip/turtle.
There is no Air Mode (code). The mixer hard-clamps each motor to 0–1, so roll and pitch authority collapse at low throttle. There is also no motor idle, so commands go to 0 and spool from standstill. Freestyle flying depends on Air Mode.
PID gains are in private units (code). Values like 0.0022 mean pilots can’t paste a real tune. Only Actual Rates exist, and that formula is correct. Betaflight, KISS, Quick and Raceflight rate types are missing, as are CLI import and a rates graph.
Motors and battery
The motor model is simple (code). Command maps linearly to RPM through a symmetric 30 ms lag, and thrust goes as RPM². There are no prop or motor thrust tables, no KV, and no asymmetric spool-down from ESC braking. There is also no rotor-inertia yaw torque, no gyroscopic rotor term, and no prop damage, motor-out or thermal limits.
The battery model is simplistic (code). Open-circuit voltage is a power curve, not a LiPo plateau. Sag is algebraic with no recovery. Current goes as command² instead of power. Capacity is fixed at 1.3 Ah and there are no pack choices, so the voltage OSD won’t behave like a pilot’s own pack.
Aerodynamics
Ground effect is far too strong (code). It gives up to +32%, and still about +14% at 0.5 m. A classic single-rotor estimate gives roughly 1–2% at one rotor diameter and about 0.1% at 0.5 m (my arithmetic). The result is a fake hover cushion and wrong landings.
Propwash is the biggest feel gap (code). It is a pair of fixed-frequency sinusoids (about 4–10 Hz). It triggers only when world-vertical descent exceeds 1.2 m/s, and it fades to zero by 9 m AGL. It is therefore absent in dive recoveries, punch-out reversals and flips at 30 m. Real propwash is broadband, body-frame and attitude-dependent, and tuning cures it. Here tuning can’t, so the lesson is inverted.
Several real effects are missing. There is no thrust loss with airspeed, no vortex-ring state and no prop interference. Wind is one global sine-sum, with no turbulence spectrum, building wakes or shear. Pilots do ask for controllable weather in sims, and one forum poster noted how few FPV sims offer it. 
intofpv

Collisions, crashes, resets
Colliders are crude (code). They are a sphere against AABBs plus a heightfield sampled at the center. There are no mesh colliders and nothing for wires or branches. Steep slopes can clip the sphere’s sides.
A crash is a freeze (code). Velocity is zeroed and motors cut. Any contact above 3.4 m/s total speed is fatal, using total speed rather than the normal component, so grazing a wall at 4 m/s kills you. Terrain kills at more than 4.2 m/s vertical, more than 7 m/s horizontal, or more than 62° tilt. There is no bounce, tumble, turtle, prop strike or arm break.
Disarmed contact snaps quat to identity (code). That resets your heading too.
There is no instant re-arm. Only a full reset exists.
“LOST LINK” is a hard crash (code). It triggers at 460 m or 380 m altitude, instead of coming from a link budget.
Input and latency
Sticks update once per frame (code). The Gamepad API is polled once per animation frame, so sticks are constant across about 8 physics steps at 60 Hz. The 500 Hz loop buys numerical accuracy, not responsiveness. There is no WebHID path or input timestamping. Expect a couple of frames of input-to-photon latency (est.), so measure it. ELRS itself is advertised at 2–4 ms, so the browser is the bottleneck. 
unmannedtechshop

There is one fixed axis map for every pad (code). Yaw is axis 0, throttle 1, roll 2 and pitch 3. I found no remap or calibration code, only deadzone and invert. An EdgeTX radio’s default channel order (AETR, as I recall) would be scrambled unless the user matches the map.
Radio controls are missing. There is no switch mapping, so arming is Cross or Space only. There are no mode switches, calibration wizard, throttle curve, per-model profiles or rumble (vibrationActuator).
Video
The camera is not a fisheye. It is rectilinear at 92° plus a barrel shader (0.085). Real FPV cameras are roughly 120–150° with 4:3 crops (est.). Edge stretch and speed perception differ. Others have done fisheye and motion blur in three.js. 
discourse.threejs.org

The analog pass is single-pass hash noise, tear and chroma offset (code). There are no interlaced fields, YUV bleed or sync roll.
The OSD is drawn crisp over the video (code). Real analog OSD is burned in before the VTX, so it degrades with the picture.
One lq drives both the OSD LQ and the video degradation (code). It updates every 120 ms from distance to the pad plus a line-of-sight sample. In reality the RC link and the 5.8 GHz video link are separate, and video dies long before RC. There is no failsafe.
“Digital” just turns effects off (code). There are no macroblocking, freeze or blue-screen artifacts.
There is no camera-ahead-of-CG geometry, and props never appear in frame.
OSD, audio, content
The OSD is custom canvas drawing (code). It has no character grid or font, no layout editor and no warning messages.
Audio is oscillators (code). It uses saw and square voices low-passed at 2.6 kHz. I saw no blade-pass harmonics, Doppler or 3D for line-of-sight, and no crash or scrape sounds, though I only skimmed it.
The world is one procedural valley and compound (code). I found no trees or vegetation, wires or track editor.
Slalom gates are 3 m radius with no collidable frames (code). Race gates are far tighter, roughly 1.5–2 m (est.). There are no laps, splits or start gate.
The “AVG SPEED” stat is fake (code). It is gates × 30 ÷ time. Pilots will notice, so fix it first.
Data and engineering
The 60 Hz replay is a trace, not a re-simulation (code). Telemetry is 100 Hz and records post-shaping sticks. Step counts depend on frame timing: dt is clamped to 0.1, the accumulator to 0.25 and steps to 42. Leaderboards can’t be verified yet.
Cross-browser determinism isn’t guaranteed. Math.sin, exp and pow are engine-defined, so Chrome and Node (both V8) likely match while Firefox and Safari may not.
Everything runs on one main thread. Physics, render, audio and UI share it, and ui.ts alone is 34 KB.
The 8 test suites check internal consistency, not reality. Nothing validates against real flight data, so “realistic” is unproven. There is no CI.
Versus the incumbents
Sim	Price	Where it’s ahead of Ender
VelociDrone	$22.99 
blog.uavmodel.com

	Reputation for best physics, MultiGP’s racing sim, community-run track editor and library; iPad version with leaderboard playback and cross-play. Weakness: dated graphics, not on Steam, paid DLC 
velocidrone.com
 +2


Liftoff	$19.99 
blog.uavmodel.com

	13k+ Steam reviews, overwhelmingly positive; advanced level editor and customization 
store.steampowered.com

oscarliang


Uncrashed	$16.99 
blog.uavmodel.com

	7k+ reviews, 95% positive; big urban freestyle maps. Physics is between Liftoff and Tryp, more forgiving than VelociDrone 
gg

blog.uavmodel.com


Tryp	$19.99 
blog.uavmodel.com

	Early Access, 5 high-quality maps; Unreal Engine 5 visuals for cinematic freestyle 
store.steampowered.com

dronesgator


FPV.SkyDive	free	A credible free route across desktop and mobile 
blog.unmanned.tech


These price figures come from a review blog and move with sales. The incumbents’ physics reputations are community claims, not benchmarks.

Where Ender can actually win:

Instant start, with no install or purchase.
Open, deterministic physics.
Verified replays.
Signal-loss training. One review blog says static and breakup are something sims never prepare you for. Treat that as a hypothesis, not a fact. 
blog.uavmodel.com

Blackbox-compatible logs.
Classroom and hackability.

Where it cannot win soon: content volume, track ecosystems and MultiGP ties.

2. Civilian and commercial wedges
Tier 1: cheap, differentiating, solo-feasible
First flight in 60 seconds. Open a link, plug in your radio, fly. Setups, rates and tracks travel as shareable URLs, which suits YouTube descriptions and club posts. Measure time-to-first-flight.
Rates and feel lab. Paste Betaflight rates and a CLI dump, then fly them. It is viral and cheap, but only after the Section 1 fixes.
Verified-replay leaderboards and ghosts. Your deterministic kernel is the unfair advantage. Record per-step inputs and re-simulate server-side. A V8-based worker should match Chrome, but test it. Start asynchronous with weekly tracks.
Signal-loss and failsafe training. Cover analog versus digital artifacts, a separate RC link, and failsafe behavior. It’s unique, and you already have the shader. It needs the fidelity fixes first.
Blackbox CSV export plus an in-browser tune lab. Show step response and spectrograms, and let pilots open sim flights in their usual tools. Pilots and engineers both respect it.
Track editor plus user-made content. The editor saves to URLs, and creators can publish “fly my line” scenes. Study the splat route ShramkoGSFPV took, and check its license before reusing code.
Tier 2: after the loop works
Radio, FC and retailer partnerships. Retailers already bundle sims: BetaFPV lists a simulator Steam key. The cheap offer is certified compatibility with specific radios, plus bundle codes. Per-unit money will be small, so negotiate and don’t assume. 
betafpv

Education and robotics. A classroom edition with in-browser flight-controller coding (for example Pyodide), PID labs, rates and mixer lessons, and a teacher dashboard. It brings trust and contributors more than revenue.
Clubs and virtual qualifiers. Run weekly events with verified replays for clubs and school teams.
Coaching analytics and a Pro tier. Report stick smoothness, line choice, throttle discipline and crash causes, with ghost comparison and coach dashboards.
Sponsored digital twins. Real quads with manufacturer bench data in a quad library.
Steam/Epic desktop wrapper. FPVSIM shows it can coexist with a browser version. Do it around months 8–10.
Cinematography. Add a chase-car framing mission and DVR export (MediaRecorder or WebCodecs). You can also plan shots with cinematic rates on a scanned real spot.
Inspection and rescue-style scenarios. Try these only with a real pilot-customer. In my judgment FPV is not the main tool for inspection or rescue work, and a general training product has no buyer yet.
Tier 3: traps
Out-detailing Velocidrone’s physics reputation or the incumbents’ content.
“Most realistic” claims without published data.
Real-time multiplayer first. Netcode, cost and anti-cheat come before there’s an audience.
Embedding Betaflight WASM in a closed-source product. GPL risk, so decide the license first.
Selling telemetry as a data business. Use it for coaching and difficulty tuning only. Privacy rules (GDPR, India’s DPDP) also apply.
VR or mobile first.
A Betaflight-clone configurator UI.

Open-source-to-pro: choose a permissive kernel (MIT or Apache) and charge for hosted services. Those are cloud tracks, ghosts, analytics, a Pro tier, a desktop one-time purchase and classroom seats. Incumbents sell one-time at about $15–23, so a subscription for core flying is a hard sell. Test packs and Pro cloud features instead. These price ideas are my guesses, not data.

Revenue reality: this looks like a niche worth a sustainable small business, not venture scale, unless it becomes a training or education platform. I can’t size the market reliably, so treat the first year as proving fidelity and a retained audience.

3. Prioritized roadmap
Weeks 1–2: credibility triage (no new features)
Replace Target Intercept with a chase-cam framing mission or delete it. Rename the interceptor preset, and retheme to a generic freestyle park, quarry or warehouse.
Choose a license and add LICENSE and CONTRIBUTING.
Fix visible lies:
the fake average speed,
ground-effect magnitude,
propwash altitude cutoff,
OSD in the video path,
README “realistic” claims.
Redo the airframe numbers as a sourced 5" freestyle preset: arm 0.0796 per axis, TWR about 8, CdA about 0.012–0.015, hover near 30%. Add tests, as your CLAUDE.md requires.
Add Air Mode and motor idle.
Add axis remap, a calibration wizard and switch mapping, and test with 3 real radios.
Measure input-to-photon latency with a 240 fps phone camera and publish the number.
Build a determinism harness. Record per-step inputs, re-run in Node and compare hashes in CI.
Exit: 20 pilots fly with their own radio within 60 seconds, and replay hashes match in Chrome and Node.
Months 2–3: flight-feel fidelity and validation
Run the FC at 4 kHz or more and the plant at 2 kHz or more. Add gyro noise and filters, plus feedforward, TPA, I-term relax, anti-gravity and D-min in Betaflight units. Add more rate types and CLI-diff import.
Rebuild propwash: broadband, body-frame, altitude-independent. Add thrust loss with airspeed, anisotropic drag, asymmetric spool and prop reaction torque.
Rebuild collisions: swept capsule against meshes with restitution and friction, plus tumble, turtle, prop strike and instant re-arm.
Publish validation report v1, the credibility artifact. Overlay sim against real logs from a known 5" for hover throttle, step response, thrust, top speed against pitch angle and voltage sag. Public datasets such as UZH-FPV may help (from memory; verify).
Ship Blackbox CSV export and the tune lab.
Exit: a blind A/B with about 10 pilots against Liftoff and Velocidrone, plus the published overlay.
Months 3–5: racing and freestyle loop
Build the track system: start/finish, laps, splits, checkpoint order and collidable gate frames. Add a JSON track format and web editor.
Build the backend: accounts, leaderboards, ghosts, server-side replay verification and a weekly challenge.
Make three flagship maps, with real vegetation and wires:
an indoor warehouse,
a park with trees,
a mountain or long-range map.
Video v2: a true fisheye or cubemap camera with FOV and aspect presets, plus motion blur. Add interlaced analog with the OSD in the video path, separate RC and video links, failsafe, digital artifacts and DVR export.
Audio v2: sampled motor loops with blade-pass harmonics, Doppler, 3D for line-of-sight, scrape and crash sounds, and wind, on an AudioWorklet.
Add rumble.
Exit: about 100 verified laps per week. Set retention targets after you have a baseline.
Months 5–7: builds, quads and scenarios
Build the editor for frame, motor, prop, battery and camera, with mass, inertia and thrust derived from components. Add a library covering a 5" freestyle, a 5" race, a 3.5" ducted cinewhoop, a 3" toothpick, a 65 mm 1S whoop and a 7" long-range.
Add scenarios: freestyle gaps, chase-car cinematography, indoor confined-space flying, find-the-marker in a field, and signal-loss drills.
Add coaching analytics and the Pro tier.
Build a real-time multiplayer MVP: 8 players or fewer, with no quad-to-quad collisions and WebRTC data channels. Sync state at 30–60 Hz with interpolation, and verify results by post-race replay.
Months 7–9: platform and partners
Wrap it for Steam and Epic.
Ship the education edition and run 3 school or club pilots.
Start one retailer or radio-brand pilot covering compatibility certification and bundle codes.
Add a WebGPU path and splat scenes with collision proxies.
Exit: one signed partner or three school pilots.
Months 9–12: scale and decision
Publish validation report v2, release the kernel on npm, and write a short technical post.
Run open kernel challenges to attract engineers, for example implementing an RPM filter or a new quad.
Run Season 1 of the league with a sponsor, and start a creator revenue share.
Decide between three directions: a sim business, an education platform, or open-source training infrastructure.

Proof points that make pilots and engineering leads take Ender seriously:

The published validation overlay.
Blind A/B results.
A measured latency number.
Time-to-first-flight under 60 seconds.
Weekly verified-lap volume.
Endorsement from a few well-known pilots.

I’d start Monday with the week 1–2 list. The license, the intercept mission, the fake stat and the radio mapping can each be done in a day or two.

Sources: gillasg/ender (README, src/sim/*, src/app/game.ts, src/app/missions.ts, src/input/*, src/render/post.ts, src/audio/motor-synth.ts, AGENTS.md)


Create a doc





11 minutes ago
