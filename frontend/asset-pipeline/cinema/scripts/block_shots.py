"""Generate docs/frontend/overview/SHOT_MANIFEST.json v0.2 from world.json v0.3 and PRODUCTION_PLAN §4.

Camera keys are computed from world landmarks and poses (never typed as raw coordinates), so the manifest
stays consistent with the terrain and check_world.py. Pure numpy, no bpy.
Run: "$PY" -I frontend/asset-pipeline/cinema/scripts/block_shots.py   (prints one JSON line)
"""
from __future__ import annotations

import json
import math
import sys
from pathlib import Path

import numpy as np

HERE = Path(__file__).resolve()
sys.path.insert(0, str(HERE.parents[1] / "lib"))
from kw_terrain import height, world  # noqa: E402

OUT = HERE.parents[4] / "docs" / "frontend" / "overview" / "SHOT_MANIFEST.json"
FPS = 24
# PRODUCTION_PLAN §3 speed limits (m/s) per motion class; enforced by tests/unit/shot-manifest.test.ts
SPEED_LIMITS = {"eye": 0.9, "ground": 0.2, "rising": 12.0, "macro": 0.2, "interior": 0.9}   # screen-time speeds


def gz(xy) -> float:
    return float(height(np.array([xy[0]]), np.array([xy[1]]))[0])


def u(b: float) -> np.ndarray:
    r = math.radians(b)
    return np.array([math.sin(r), math.cos(r)])


def brg(a, b) -> float:
    return math.degrees(math.atan2(b[0] - a[0], b[1] - a[1])) % 360


def at(xy, agl: float) -> list[float]:
    return [round(float(xy[0]), 3), round(float(xy[1]), 3), round(gz(xy) + agl, 3)]


def look(pos, tgt) -> tuple[float, float]:
    d = np.asarray(tgt, float) - np.asarray(pos, float)
    return round(brg(pos, tgt), 2), round(math.degrees(math.atan2(d[2], math.hypot(d[0], d[1]))), 2)


def key(f: int, pos, heading: float, pitch: float, focus_m: float) -> dict:
    return {"f": f, "pos": pos, "headingDeg": round(heading % 360, 2), "pitchDeg": round(pitch, 2), "focusM": round(focus_m, 3)}


def shot(sid, frames, lens, fstop, keys, cls, motion, focus, hold=None, shake=None, set_="world", time=None):
    s = {"id": sid, "frames": frames, "lensMm": lens, "fStop": fstop, "class": cls, "set": set_, "hold": hold,
         "locked": all(k["pos"] == keys[0]["pos"] and k["headingDeg"] == keys[0]["headingDeg"] and k["pitchDeg"] == keys[0]["pitchDeg"] for k in keys),
         "shake": shake, "keys": keys, "motion": motion, "focus": focus}
    if time:
        s["timeScale"] = time
    # mean on-screen speed between consecutive keys (m/s)
    v = 0.0
    for a, b in zip(keys, keys[1:]):
        dt = (b["f"] - a["f"]) / FPS
        if dt > 0:
            v = max(v, math.dist(a["pos"], b["pos"]) / dt)
    s["speedMs"] = round(v, 3)
    return s


def main() -> int:
    w = world()
    L, P = w["landmarks"], w["poses"]
    T = np.array(L["heroTree"]["base"], float); cr = L["heroTree"]["crown"]
    C = np.array(L["outcropB"]["center"], float)
    PB = np.array(P["B"]["position"], float)
    B_eye, B_head, B_pitch, B_lens = P["B"]["eyeAGL"], P["B"]["headingDeg"], P["B"]["pitchDeg"], P["B"]["lensMm"]
    rim = C + (L["outcropB"]["topRadiusM"] + 0.2) * u(brg(C, T))
    rock = lambda xy, e: [round(float(xy[0]), 3), round(float(xy[1]), 3), round(gz(C) + e, 3)]  # noqa: E731  eye above the rock top
    crown_pt = [T[0], T[1], gz(T) + cr["centerAGL"]]
    fb = np.asarray(L["furrowHero"]["path"], float)
    head = fb[0]; fdir = (fb[1] - fb[0]) / np.linalg.norm(fb[1] - fb[0]); fb_b = brg(fb[0], fb[1])
    PR = head + P["R"]["arcFromHeadM"] * fdir
    R_head, R_pitch = P["R"]["headingDeg"], P["R"]["pitchDeg"]
    sh = L["shed"]; scx, scy = sh["center"]; sx, sy, _ = sh["size"]
    east = {o["wall"]: o for o in sh["openings"]}["east"]
    bench = sh["bench"]
    floor = gz((scx, scy))
    jar = np.array([scx + sx / 2 - bench["depthM"] / 2, scy + bench["offsetM"], floor + bench["heightM"] + 0.08])
    road = np.asarray(L["road"]["path"], float)
    rdir = (road[1] - road[0]) / np.linalg.norm(road[1] - road[0]); r_b = brg(road[0], road[1])
    fork = np.array(L["channelBranch"]["path"][0], float)

    ch = []

    def chapter(cid, title, f0, f1, phase, shots, out, cuts=(), phase_end=None, ctas=(), cues=(), features=(), fixtures=(), mobile=0.5, cost="B", physics=()):
        c = {"id": cid, "title": title, "frameStart": f0, "frameEnd": f1, "lightPhase": phase, "copyKey": cid,
             "costClass": cost, "mobileCrop": {"centerX": mobile}, "segments": shots, "cuts": list(cuts), "transitionOut": out,
             "physics": list(physics), "features": list(features), "dataFixtureRefs": list(fixtures), "overlayCues": list(cues), "ctas": list(ctas)}
        if phase_end:
            c["lightPhaseEnd"] = phase_end
        ch.append(c)

    # ---------------- ch01 · The sky decides first (Pose B -> walk to the rim -> into the old guava)
    p0 = at(PB, B_eye)
    q_xy = PB + 0.85 * (rim - PB)
    q = rock(q_xy, 1.45)
    e = rock(rim, 0.9)
    hq = B_head - 0.6 * ((B_head - brg(rim, T)) % 360)
    he, pe = look(e, crown_pt)
    chapter("ch01", "The sky decides first", 0, 192, "P1_overcast_rain", [
        shot("01A", [0, 24], B_lens, [8, 8], [key(0, p0, B_head, B_pitch, 25), key(24, p0, B_head, B_pitch, 25)], "eye",
             "Poster frame (LCP still): the storm wall over the far plots, rain curtains under the base, warm dawn light on the front, wind in the foreground grass", "25 m"),
        shot("01B", [24, 168], B_lens, [8, 8], [key(24, p0, B_head, B_pitch, 25), key(168, q, hq, -6, 12)], "eye",
             "Gust front; rain crosses the plots, then the orchard edge. We walk toward the outcrop rim, turning left with the rain toward the old guava; first drops darken the granite at our feet (f100-160)",
             "25 m -> 12 m", shake={"preset": "walk", "amp": 0.25}),
        shot("01C", [168, 192], B_lens, [8, 5.6], [key(168, q, hq, -6, 12), key(192, e, he, pe, 0.3)], "eye",
             "Crouch at the rim and push into the guava crown; leaves bounce under the drops; a dark leaf fills the frame by f188", "12 m -> 0.3 m",
             shake={"preset": "walk", "amp": 0.2}),
    ], {"type": "occlusion", "occluder": "dark guava leaf across the lens", "frames": [184, 192], "match": "velocity and luminance"},
        ctas=[{"key": "primary", "route": "/demo/start", "primary": True}, {"key": "secondary", "route": "#ch02"}],
        mobile=0.55, cost="B", physics=["one wind field from 225 deg", "rain curtains only at 300-1500 m", "wet-spot mask blooms on granite"])

    # ---------------- ch02 · The first drop (macro set placed at the head of F-B3)
    tip = np.array([head[0], head[1], gz(head) + L["heroTree"]["lowBranchTipAGL"]])
    m_head = 105.0                                       # into the dark orchard, sun (68 deg) 37 deg left: backlit drop
    cam0 = np.r_[tip[:2] - 0.24 * u(m_head), tip[2] + 0.03]
    cam1 = np.r_[tip[:2] - 0.22 * u(m_head), tip[2] + 0.03]
    cam2 = np.r_[cam1[:2], tip[2] - 0.42]
    r3 = lambda v: [round(float(x), 3) for x in v]  # noqa: E731
    hp0 = look(cam0, tip); hp1 = look(cam1, tip); hp2 = look(cam2, [tip[0], tip[1], tip[2] - 0.45])
    chapter("ch02", "The first drop", 192, 360, "P1_overcast_rain", [
        shot("02A", [192, 204], 60, [11, 11], [key(192, r3(cam0), *hp0, 0.24), key(204, r3(cam0), *hp0, 0.24)], "macro",
             "The leaf clears the lens: branch, neighbouring leaves and the orchard readable behind (ch02_branch_v10 composition)", "drop at the leaf tip", set_="macro_ch02"),
        shot("02B", [204, 276], 60, [11, 11], [key(204, r3(cam0), *hp0, 0.24), key(276, r3(cam1), *hp1, 0.22)], "macro",
             "2 cm slow push; a water film runs down the midrib and feeds the drop; backlit rain streaks against the dark orchard", "drop", set_="macro_ch02"),
        shot("02C", [276, 300], 60, [11, 11], [key(276, r3(cam1), *hp1, 0.22), key(300, r3(cam1), *hp1, 0.22)], "macro",
             "Time ramps 1x -> 8x as the neck thins (motivated, baked)", "drop", set_="macro_ch02", time=[1, 8]),
        shot("02D", [300, 360], 60, [11, 11], [key(300, r3(cam1), *hp1, 0.22), key(360, r3(cam2), *hp2, 0.25)], "macro",
             "Pinch-off at f~300, satellite droplet, damped leaf-tip recoil; the drop wobbles (l=2) through a 0.5 m fall; the puddle rises into frame and the impact lands on the cut",
             "tracks the falling drop", set_="macro_ch02", time=[8, 8]),
    ], {"type": "match-on-action", "occluder": None, "frames": [356, 364], "match": "drop impact, vertical velocity"},
        mobile=0.5, cost="A", physics=["drop 2-4 mm, gravity 9.81, water IOR 1.333", "falls 0.5 m (~0.32 s real, ~61 frames at 8x)"])

    # ---------------- ch03 · Where water meets land (ant's-eye lateral dolly; water moves screen left -> right)
    g_head = (fb_b - 84) % 360                            # looks across F-B3 so downhill flow reads left -> right
    c0 = head - 0.6 * u(g_head)
    c1 = c0 + 0.75 * fdir
    stake = c1 + 0.2 * u(g_head)
    c2 = stake - 0.06 * u(g_head)
    k = lambda f, xy, agl, h, p, fm: key(f, at(xy, agl), h, p, fm)  # noqa: E731
    chapter("ch03", "Where water meets land", 360, 528, "P1_overcast_rain", [
        shot("03A", [360, 408], 35, [8, 8], [k(360, c0, 0.12, g_head, -6, 0.6), k(408, c0, 0.12, g_head, -6, 0.6)], "ground",
             "Crown splash and Worthington jet (8x -> 1x by f400); capillary ring ripples", "0.6 m (puddle)", time=[8, 1]),
        shot("03B", [408, 504], 35, [8, 8], [k(408, c0, 0.12, g_head, -6, 0.6), k(504, c1, 0.12, g_head, -6, 0.6)], "ground",
             "Dolly 0.75 m downhill alongside F-B3, 5-10 cm past stems: water trickles round clods past staked tomato seedlings; wet/dry front, fallen guava leaves, footprints; the rain eases (P1 -> P2)",
             "0.6 m", shake={"preset": "breath", "amp": 0.1}),
        shot("03C", [504, 528], 35, [8, 8], [k(504, c1, 0.12, g_head, -6, 0.6), k(528, c2, 0.25, g_head, 4, 0.06)], "ground",
             "Meets a tomato stake and begins to rise; the stake fills the frame", "0.6 m -> 0.06 m (stake)"),
    ], {"type": "occlusion", "occluder": "tomato stake (vertical bridge)", "frames": [520, 536], "match": "vertical velocity"},
        phase_end="P2_clearing", ctas=[{"key": "primary", "route": "/app/farm"}],
        cues=[{"id": "evidence-kinds", "frames": [440, 520], "kind": "dom-legend", "copy": "proof"}],
        features=["F01"], fixtures=["farm.OBSERVATIONS", "farm.SOIL", "farm.INDICES[NDMI]"], mobile=0.45, cost="A",
        physics=["runoff follows the heightfield downhill along F-B3", "wet/dry soil front advances"])

    # ---------------- ch04 · The living farm (rise at Pose R, crane back over the orchard)
    c_end = np.array([22.0, 2.0]); c_tgt = [-5.0, -45.0, gz((-5, -45))]
    ce = at(c_end, 45); hc, pc = look(ce, c_tgt)
    settle = c_end + 1.0 * (c_end - PR) / np.linalg.norm(c_end - PR); cs = at(settle, 46); hs, ps = look(cs, c_tgt)
    chapter("ch04", "The living farm", 528, 720, "P3_cleared", [
        shot("04A", [528, 576], 30, [8, 8], [k(528, PR, 0.25, R_head, 2, 0.3), k(560, PR, 1.1, R_head, R_pitch, 4), k(576, PR, 1.1, R_head, R_pitch, 4)], "rising",
             "Rise along the stake 0.25 -> 1.1 m, leaves pass the lens; Pose R reached at f560 (rephotography reference, young plants)", "0.3 m -> 4 m"),
        shot("04B", [576, 696], 30, [8, 8], [k(576, PR, 1.1, R_head, R_pitch, 4), key(696, ce, hc, pc, 90)], "rising",
             "Crane up and forward over plotB: cloud shadows sweep the fields; canopies wave; plots, channel, bunds, orchard and the shed's tin roof stack in depth; 2-3 distant egrets (optional)",
             "4 m -> 90 m"),
        shot("04C", [696, 720], 30, [8, 8], [key(696, ce, hc, pc, 90), key(720, cs, hs, ps, 90)], "rising",
             "Settle; field boundaries and stage markers appear (projected SVG from exported camera matrices)", "90 m"),
    ], {"type": "continuous", "occluder": None, "frames": [712, 728], "match": "same camera path"},
        ctas=[{"key": "primary", "route": "/app/farm"}],
        cues=[{"id": "field-boundaries", "frames": [690, 720], "kind": "projected-svg", "copy": "proof", "source": "export_camera_metadata.py"}],
        features=["F01"], fixtures=["farm.FIELDS", "farm.SEASONS"], mobile=0.5, cost="C",
        physics=["cloud shadows move with the 225 deg wind", "canopy sway from the shared wind field"])

    # ---------------- ch05 · Evidence comes into focus (near-nadir hold, then graphic match on the channel)
    n_xy = np.array([0.0, 5.0]); n = at(n_xy, 72)
    n_tgt = [n_xy[0] + 12.7 * u(200)[0], n_xy[1] + 12.7 * u(200)[1], gz(n_xy)]
    hn, pn = look(n, n_tgt)
    d_xy = np.array([-6.0, 16.0]); dpos = at(d_xy, 64)
    hd, pd = 200.0, -88.0                                  # no yaw at near-nadir (it reads as image rotation)
    chapter("ch05", "Evidence comes into focus", 720, 888, "P3_cleared", [
        shot("05A", [720, 792], 35, [8, 8], [key(720, cs, hs, ps, 90), key(792, n, hn, pn, 72)], "rising",
             "Rise toward near-nadir; fields resolve into a graphic pattern", "90 m -> 72 m"),
        shot("05B", [792, 852], 35, [8, 8], [key(792, n, hn, pn, 72), key(852, n, hn, pn, 72)], "rising",
             "Hold (loop): field lines lift into the separately labelled demo map; periodic cloud-shadow texture loops seamlessly", "72 m", hold="loop"),
        shot("05C", [852, 888], 35, [8, 8], [key(852, n, hn, pn, 72), key(888, dpos, hd, pd, 64)], "rising",
             "Drift and descend along the main channel; its sky-reflection line settles on the frame diagonal for the graphic match", "64 m"),
    ], {"type": "graphic-match", "occluder": None, "frames": [880, 896], "match": "channel sky-reflection line, same screen diagonal and drift direction"},
        ctas=[{"key": "primary", "route": "/app/maps"}],
        cues=[{"id": "index-layer", "frames": [792, 852], "kind": "toggle-svg", "copy": "proof"}],
        features=["F01", "MAPS"], fixtures=["farm.INDICES", "geo.FIELD_GEOMETRY"], mobile=0.5, cost="C",
        physics=["cloud-shadow texture period = hold length (seamless loop)"])

    # ---------------- ch06 · Several possible futures (one-point symmetric view down the branch channel)
    b0 = fork + np.array([0.0, 3.2]); b1 = fork + np.array([0.0, 2.2])
    chapter("ch06", "Several possible futures", 888, 1080, "P3_cleared", [
        shot("06A", [888, 936], 32, [8, 8], [k(888, b0, 1.5, 180, -60, 3), k(936, b0, 1.5, 180, -8, 20)], "eye",
             "Tilt up from the channel's sky reflection into the one-point symmetric view: the branch channel is the seam, plotA right, plotB left (same crop, same stage)", "3 m -> 20 m"),
        shot("06B", [936, 1020], 32, [8, 8], [k(936, b0, 1.5, 180, -8, 20), k(1020, b1, 1.5, 180, -8, 20)], "eye",
             "Slow push 1 m; water glints; footprints on the bund", "20 m", shake={"preset": "breath", "amp": 0.15}),
        shot("06C", [1020, 1056], 32, [8, 8], [k(1020, b1, 1.5, 180, -8, 20), k(1056, b1, 1.5, 180, -8, 20)], "eye",
             "Hold (loop): Plan A / Plan B comparison overlay (P10/P50/P90; cash and water vs limits)", "20 m", hold="loop"),
        shot("06D", [1056, 1080], 32, [8, 8], [k(1056, b1, 1.5, 180, -8, 20), k(1080, b1, 1.5, 150, -6, 2)], "eye",
             "Pan left toward the shed; a gate post wipes the frame", "20 m -> 2 m (post)"),
    ], {"type": "occlusion", "occluder": "wooden gate post", "frames": [1072, 1088], "match": "pan velocity"},
        ctas=[{"key": "primary", "route": "/app/farm/scenarios"}],
        cues=[{"id": "scenario-range", "frames": [1010, 1060], "kind": "html-svg"}],
        features=["F02"], fixtures=["decide.SCENARIOS[scn-dsr-vs-transplant]"], mobile=0.5, cost="B")

    # ---------------- ch07 · Read what is on the label (walk to the west door; hidden cut; 85 mm on the jar)
    w0 = np.array([scx - sx / 2 - 4.5, scy]); w1 = np.array([scx - sx / 2 - 2.5, scy])
    orb = 12.0
    j0 = np.r_[jar[:2] - 1.0 * u(90 + orb), jar[2] + 0.05]; j1 = np.r_[jar[:2] - 0.62 * u(90), jar[2] + 0.03]
    hj0, pj0 = look(j0, jar); hj1, pj1 = look(j1, jar)
    chapter("ch07", "Read what is on the label", 1080, 1296, "P3_cleared", [
        shot("07A", [1080, 1140], 35, [8, 8], [k(1080, w0, 1.6, 90, -3, 6), k(1140, w1, 1.6, 90, -3, 2.5)], "eye",
             "Walk 2 m to the west doorway: slippers at the threshold, cool shade inside; the door post crosses the lens", "6 m -> 2.5 m",
             shake={"preset": "walk", "amp": 0.25}),
        shot("07B", [1140, 1152], 85, [8, 8], [key(1140, r3(j0), hj0, pj0, 1.0), key(1152, r3(j0), hj0, pj0, 1.0)], "interior",
             "The post clears the lens at 85 mm (focal change hidden by the cut)", "1.0 m (jar)", set_="shed"),
        shot("07C", [1152, 1236], 85, [8, 16], [key(1152, r3(j0), hj0, pj0, 1.0), key(1236, r3(j1), hj1, pj1, 0.62)], "interior",
             "Dolly 1.0 -> 0.62 m and orbit 12 deg to square-on; sun slits from the east eave gap, dust motes in the beams; a passing cloud dims and returns them",
             "1.0 m -> 0.62 m", set_="shed"),
        shot("07D", [1236, 1296], 85, [16, 16], [key(1236, r3(j1), hj1, pj1, 0.62), key(1296, r3(j1), hj1, pj1, 0.62)], "interior",
             "Hold (sharp still at rest): OCR boxes from label_boxes.json via camera matrices; draft fields, one low-confidence flag; 'Confirm extracted fields'",
             "0.62 m", hold="still", set_="shed"),
    ], {"type": "continuous", "occluder": None, "frames": [1288, 1304], "match": "same set"},
        cuts=[{"atFrame": 1140, "type": "occlusion", "occluder": "west doorway post", "note": "35 -> 85 mm behind the post"}],
        ctas=[{"key": "primary", "route": "/app/inputs/check"}],
        cues=[{"id": "ocr-boxes", "frames": [1236, 1296], "kind": "projected-svg", "copy": "proof"}],
        features=["F03"], fixtures=["inputs.SAMPLE_DOCS[doc-herb-y]", "inputs.SAMPLE_DOCS[doc-ins-500]"], mobile=0.5, cost="D",
        physics=["dust motes: slow Brownian drift in sun beams", "cloud dimming in real time"])

    # ---------------- ch08 · A price is not the whole cost (glide along the bench, exposure adaptation outside)
    gx = jar[0] - bench["depthM"] / 2 - 0.9
    g0 = np.array([gx, scy + bench["offsetM"] + 0.6]); g1 = np.array([gx, scy + bench["offsetM"] - 0.6])
    g2 = np.array([gx + 0.2, scy + bench["offsetM"] - 0.9])
    eo = np.array([scx + sx / 2 - 0.4, scy + east["offsetM"]])
    chapter("ch08", "A price is not the whole cost", 1296, 1464, "P3_cleared", [
        shot("08A", [1296, 1368], 45, [8, 8], [k(1296, g0, 1.25, 90, -14, 1.2), k(1368, g1, 1.25, 90, -14, 1.2)], "interior",
             "Lateral glide right along the bench: two sealed sample packs and a receipt; the receipt edge aligns with the DOM comparison sheet at f1350", "1.2 m", set_="shed"),
        shot("08B", [1368, 1416], 45, [8, 8], [k(1368, g1, 1.25, 90, -14, 1.2), k(1416, g2, 1.25, 92, -14, 1.2)], "interior",
             "Near-hold: delivered-cost table readable", "1.2 m", set_="shed"),
        shot("08C", [1416, 1464], 45, [8, 8], [k(1416, g2, 1.25, 92, -14, 1.2), k(1464, eo, 1.6, r_b, -2, 30)], "interior",
             "Turn to the bright east loading opening and step out; eye-like exposure adaptation (ramp, slight overshoot, no white flash)", "1.2 m -> 30 m",
             set_="shed", shake={"preset": "walk", "amp": 0.2}),
    ], {"type": "exposure-adaptation", "occluder": None, "frames": [1456, 1472], "match": "luminance ramp"},
        ctas=[{"key": "primary", "route": "/app/inputs/quotes"}, {"key": "link", "route": "/app/inputs/groups"}],
        cues=[{"id": "delivered-cost", "frames": [1360, 1430], "kind": "html-table"}],
        features=["F03", "F05"], fixtures=["inputs.QUOTES", "inputs.INVENTORY", "inputs.PRODUCTS"], mobile=0.5, cost="D")

    # ---------------- ch09 · A wider market (dolly along the road, crane following its curve)
    r0 = road[0] + 1.0 * rdir; r1 = r0 + 2.4 * rdir
    r2 = r1 + 10.0 * rdir; rp = at(r2, 20)
    look_tgt = list(road[2]) + [gz(road[2])]
    h9, p9 = look(rp, look_tgt)
    chapter("ch09", "A wider market", 1464, 1656, "P3_cleared", [
        shot("09A", [1464, 1536], 30, [8, 8], [k(1464, r0, 1.6, r_b, -2, 30), k(1536, r1, 1.6, r_b, -3, 30)], "eye",
             "Forward dolly along the gravel road: stacked empty crates (CC0 scans), ruts, roadside grass", "30 m", shake={"preset": "walk", "amp": 0.2}),
        shot("09B", [1536, 1608], 30, [8, 8], [k(1536, r1, 1.6, r_b, -3, 30), key(1608, rp, h9, max(p9, -20), 200)], "rising",
             "Crane to 20 m following the road's curve; morning haze; a distant unpopulated market town in silhouette", "30 m -> 200 m"),
        shot("09C", [1608, 1656], 30, [8, 8], [key(1608, rp, h9, max(p9, -20), 200), key(1656, rp, h9, max(p9, -20), 200)], "rising",
             "Hold (loop): price chart whose baseline is the projected road curve; last frame = the road curve for the shape match", "200 m", hold="loop"),
    ], {"type": "shape-match", "occluder": None, "frames": [1648, 1664], "match": "road curve -> harvest row, with the labelled time ellipsis"},
        ctas=[{"key": "primary", "route": "/app/markets"}, {"key": "link", "route": "/app/markets/supply"}],
        cues=[{"id": "market-chart", "frames": [1608, 1656], "kind": "native-svg"}],
        features=["F04", "F08"], fixtures=["markets.priceSeries(mkt-guntur)", "markets.forecast(mkt-guntur)", "markets.SUPPLY_REGIONS"], mobile=0.5, cost="C")

    # ---------------- ch10 · What a season is worth (Pose R, late season)
    t1 = PR + 1.8 * u(R_head + 90)
    t2 = t1 + 0.5 * u(R_head)
    chapter("ch10", "What a season is worth", 1656, 1848, "P4_late_golden", [
        shot("10A", [1656, 1680], 45, [5.6, 5.6], [k(1656, PR, P["R"]["eyeAGL"], R_head, R_pitch, 2.5), k(1680, PR, P["R"]["eyeAGL"], R_head, R_pitch, 2.5)], "eye",
             "Pose R: the road curve becomes the harvest row; caption 'Later in the season'; mature plants, red and green fruit, some yellowing leaves, filled crates at the row end", "2.5 m"),
        shot("10B", [1680, 1776], 45, [5.6, 5.6], [k(1680, PR, P["R"]["eyeAGL"], R_head, R_pitch, 2.5), k(1776, t1, P["R"]["eyeAGL"], R_head, R_pitch, 2.5)], "eye",
             "Lateral track 1.8 m right along the row: backlit rim light, golden haze", "2.5 m", shake={"preset": "breath", "amp": 0.15}),
        shot("10C", [1776, 1812], 45, [5.6, 5.6], [k(1776, t1, P["R"]["eyeAGL"], R_head, R_pitch, 2.5), k(1812, t1, P["R"]["eyeAGL"], R_head, R_pitch, 2.5)], "eye",
             "Hold (loop): recorded vs modelled waterfall", "2.5 m", hold="loop"),
        shot("10D", [1812, 1848], 45, [5.6, 5.6], [k(1812, t1, P["R"]["eyeAGL"], R_head, R_pitch, 2.5), k(1848, t2, 0.8, R_head, -10, 0.08)], "eye",
             "Push 0.5 m into the near row's tomato foliage; leaves fill the frame by f1844 (D-OV-021: replaces 'rise into the guava', which sits behind Pose R)", "2.5 m -> 0.08 m"),
    ], {"type": "occlusion", "occluder": "tomato then guava leaves (leaf-to-leaf)", "frames": [1840, 1856], "match": "forward velocity reversed into ch11's pull-back"},
        ctas=[{"key": "primary", "route": "/app/money"}],
        cues=[{"id": "season-waterfall", "frames": [1776, 1812], "kind": "native-svg"}, {"id": "later-caption", "frames": [1656, 1700], "kind": "dom-caption", "copy": "proof"}],
        features=["F07", "F10"], fixtures=["money.margin(LEDGER_SEED, ssn-kharif-2026, actual)", "money attribution (modelled range)"], mobile=0.5, cost="B")

    # ---------------- ch11 · The right moment (mirror of ch01 back to Pose B)
    chapter("ch11", "The right moment", 1848, 2016, "P4_late_golden", [
        shot("11A", [1848, 1872], B_lens, [5.6, 8], [key(1848, e, he, pe, 0.3), key(1872, q, hq, -6, 12)], "eye",
             "Pull back out of the guava leaves (mirror of 01C)", "0.3 m -> 12 m"),
        shot("11B", [1872, 1968], B_lens, [8, 8], [key(1872, q, hq, -6, 12), key(1968, p0, B_head, B_pitch, 25)], "eye",
             "Drift back to the outcrop top, turning right and rising, decelerating: long shadows, reservoir glow, palmyra silhouettes, calm grass", "12 m -> 25 m",
             shake={"preset": "breath", "amp": 0.15}),
        shot("11C", [1968, 2016], B_lens, [8, 8], [key(1968, p0, B_head, B_pitch, 25), key(2016, p0, B_head, B_pitch, 25)], "eye",
             "Still = Pose B, the frame-0 composition, golden; final copy and CTAs; end poster", "25 m", hold="still"),
    ], {"type": "end", "occluder": None, "frames": [2016, 2016], "match": "bookend with frame 0"},
        ctas=[{"key": "primary", "route": "/demo/start", "primary": True}, {"key": "secondary", "route": "/features"}],
        mobile=0.55, cost="B")

    man = {
        "$comment": "Single source of truth for the Overview v3 film and page. GENERATED by asset-pipeline/cinema/scripts/block_shots.py from world.json; never edit by hand. Positions [x,y,z] in metres, world.json axes, z absolute (AMSL). headingDeg: compass bearing of the view (0=N, 90=E). frames are end-exclusive. Copy lives in frontend/lib/i18n/overview.en.json under chapters[copyKey].",
        "version": "0.2.0", "world": "frontend/asset-pipeline/cinema/config/world.json", "worldVersion": w["version"],
        "fps": FPS, "frames": 2016, "shutterDeg": 180, "sensor": {"widthMm": 36, "fit": "horizontal"},
        "masterResolution": {"target": [3840, 2160], "status": "pending G3 benchmark"},
        "speedLimitsMs": SPEED_LIMITS, "chapters": ch,
    }
    OUT.write_text(json.dumps(man, indent=1, ensure_ascii=False) + "\n", encoding="utf8")
    segs = [s for c in ch for s in c["segments"]]
    over = [s["id"] for s in segs if s["speedMs"] > SPEED_LIMITS[s["class"]]]
    print(json.dumps({"ok": not over, "chapters": len(ch), "shots": len(segs), "overSpeed": over,
                      "maxSpeed": {c: max([s["speedMs"] for s in segs if s["class"] == c], default=0) for c in SPEED_LIMITS}}))
    return 1 if over else 0


if __name__ == "__main__":
    sys.exit(main())
