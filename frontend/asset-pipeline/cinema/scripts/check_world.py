"""Landmark invariants for world.json v0.3 (PRODUCTION_PLAN §2.4, D-OV-014/015/020). Pure numpy, no bpy.

Prints one JSON line {"ok": bool, "failed": [...], "metrics": {...}}; exit code 1 when any check fails.
Run: "$PY" -I frontend/asset-pipeline/cinema/scripts/check_world.py
"""
from __future__ import annotations

import json
import math
import sys
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "lib"))
from kw_terrain import SEASON_MIX, dist_to_polyline, farm_plane, height, world  # noqa: E402

LENS_SENSOR_W = 36.0                      # full-frame width, mm (16:9 frame uses the full width)


def unit(b_deg: float) -> np.ndarray:
    r = math.radians(b_deg)
    return np.array([math.sin(r), math.cos(r)])


def bearing(a, b) -> float:
    return math.degrees(math.atan2(b[0] - a[0], b[1] - a[1])) % 360


def ang_diff(a: float, b: float) -> float:
    return (a - b + 180) % 360 - 180


def h1(p) -> float:
    return float(height(np.array([p[0]]), np.array([p[1]]))[0])


def inside(p, bounds, margin=0.0) -> bool:
    (x0, y0), (x1, y1) = bounds
    return x0 + margin <= p[0] <= x1 - margin and y0 + margin <= p[1] <= y1 - margin


def rect_dist(p, bounds) -> float:
    (x0, y0), (x1, y1) = bounds
    dx = max(x0 - p[0], 0, p[0] - x1)
    dy = max(y0 - p[1], 0, p[1] - y1)
    return math.hypot(dx, dy)


def arc_point(path, s: float) -> np.ndarray:
    pts = np.asarray(path, float)
    for a, b in zip(pts[:-1], pts[1:]):
        L = float(np.linalg.norm(b - a))
        if s <= L:
            return a + (b - a) * s / L
        s -= L
    return pts[-1]


def main() -> int:
    w = world()
    L, P = w["landmarks"], w["poses"]
    checks: dict[str, bool] = {}
    m: dict[str, object] = {}

    # --- season, wind, light (D-OV-015)
    checks["version_0.3"] = w["version"].startswith("0.3.")
    checks["wind_from_225"] = w["wind"]["fromBearingDeg"] == 225
    want = {"P1_overcast_rain": (68, 7), "P2_clearing": (72, 15), "P3_cleared": (80, 45), "P4_late_golden": (250, 7)}
    checks["sun_phases"] = all((w["lightingPhases"][k]["sunAzDeg"], w["lightingPhases"][k]["sunElDeg"]) == v for k, v in want.items())
    checks["field_season_mapped"] = set(w["fieldSeason"]) == set(w["lightingPhases"]) and set(w["fieldSeason"].values()) <= set(SEASON_MIX)
    checks["grove_band_stable"] = len({(c[3], c[4]) for c in SEASON_MIX.values()}) == 1   # groves cannot move between phases

    # --- Pose B on the outcrop at the guava block's west edge
    oc, B = L["outcropB"], P["B"]
    pb = np.array(B["position"], float)
    guava = next(b for b in L["orchard"]["blocks"] if "Psidium" in b["species"])
    (gx0, gy0), (gx1, gy1) = guava["bounds"]
    checks["outcrop_height_5_9"] = 5.0 <= oc["heightM"] <= 9.0
    checks["poseB_on_outcrop_top"] = math.dist(pb, oc["center"]) <= oc["topRadiusM"]
    checks["poseB_at_guava_west_edge"] = abs(pb[0] - gx0) <= 2.5 and gy0 <= pb[1] <= gy1
    top_rel = h1(pb) - float(farm_plane(pb[0], pb[1]))
    m["poseB_rock_above_farm_m"] = round(top_rel, 2)
    checks["heightfield_outcrop"] = oc["heightM"] - 0.6 <= top_rel <= oc["heightM"] + 0.3
    eye_b = h1(pb) + B["eyeAGL"]

    # --- frame-0 frustum (horizontal) and what it contains
    half = math.degrees(math.atan(LENS_SENSOR_W / 2 / B["lensMm"]))
    head = B["headingDeg"]
    in_frame = lambda q: abs(ang_diff(bearing(pb, q), head)) <= half  # noqa: E731
    centroid = lambda b: [(b[0][0] + b[1][0]) / 2, (b[0][1] + b[1][1]) / 2]  # noqa: E731
    checks["plots_in_frame0"] = in_frame(centroid(L["plotA"]["bounds"])) and in_frame(centroid(L["plotB"]["bounds"]))
    res = L["reservoir"]
    m["reservoir_m"] = round(math.dist(pb, res["center"]), 1)
    checks["reservoir_650_850_in_frame"] = 650 <= m["reservoir_m"] <= 850 and in_frame(res["center"])

    # --- heroTree: occluder that does not spoil frame 0, but is reachable in ch01
    ht = L["heroTree"]; cr = ht["crown"]
    tb = np.array(ht["base"], float)
    checks["heroTree_in_guava_block_edge"] = gx0 - 1 <= tb[0] <= gx0 + 6 and gy0 - 1 <= tb[1] <= gy1
    checks["heroTree_clear_of_outcrop"] = math.dist(tb, oc["center"]) > oc["baseRadiusM"]
    d = math.dist(pb, tb)
    b = bearing(pb, tb)
    hw = math.degrees(math.asin(min(1.0, cr["radiusM"] / d)))
    lo, hi = head - half, head + half
    bb = head + ang_diff(b, head)
    intr = max(0.0, min(hi, bb + hw) - max(lo, bb - hw)) / (2 * half)
    m["crown_intrusion_frame0"] = round(intr, 3)
    checks["crown_intrusion_le_10pct"] = intr <= 0.10
    # reach: stand at the outcrop rim toward the tree (lean 0.2 m), eye 0.9-1.62 m above the rock top
    rim = np.array(oc["center"], float) + (oc["topRadiusM"] + 0.2) * unit(bearing(oc["center"], tb))
    rock = h1(np.array(oc["center"]))
    zc = h1(tb) + cr["centerAGL"]
    best = (9e9, None)
    for e in np.linspace(0.9, 1.62, 13):
        q = np.array([rim[0], rim[1], rock + e])
        k = math.hypot(math.dist(q[:2], tb) / cr["radiusM"], (q[2] - zc) / cr["halfHeightM"])
        best = min(best, (k, round(float(e), 2)), key=lambda t: t[0])
    m["crown_reach_k"] = round(best[0], 3)                     # <=1 means the lens is inside the leaves
    m["crown_reach_eye_above_rock"] = best[1]
    checks["crown_reachable_from_rim"] = best[0] <= 1.0
    m["ch01_walk_m"] = round(math.dist(pb, rim), 2)
    m["ch01_turn_deg"] = round(abs(ang_diff(bearing(pb, tb), head)), 1)
    checks["ch01_walk_le_4m"] = m["ch01_walk_m"] <= 4.0
    checks["crown_top_vs_height"] = abs(cr["centerAGL"] + cr["halfHeightM"] - ht["heightM"]) <= 0.3

    # --- F-B3: head under the crown, downhill, drop height
    fb = L["furrowHero"]["path"]
    head_pt = np.array(fb[0], float)
    checks["FB3_head_under_crown"] = math.dist(head_pt, tb) <= cr["radiusM"] - 0.5
    checks["FB3_head_at_plotB_corner"] = rect_dist(head_pt, L["plotB"]["bounds"]) <= 1.5
    zs = [h1(arc_point(fb, s)) for s in np.linspace(0.5, 15, 8)]
    checks["FB3_downhill"] = all(b2 < a2 for a2, b2 in zip(zs, zs[1:]))
    checks["drop_fall_0.5m"] = abs(ht["lowBranchTipAGL"] - 0.5) <= 0.1

    # --- Pose R: in plotB, on F-B3, under the crown edge (ch10D rises into it)
    R = P["R"]
    pr = arc_point(fb, R["arcFromHeadM"])
    m["poseR_xy"] = [round(float(v), 2) for v in pr]
    checks["poseR_in_plotB"] = inside(pr, L["plotB"]["bounds"], 0.3)
    checks["poseR_near_crown"] = math.dist(pr, tb) <= cr["radiusM"] + 1.0
    checks["poseR_heading_matches_B"] = R["headingDeg"] == B["headingDeg"]

    # --- channels: no plot crossings, fork on main, ends in the reservoir
    def poly_samples(path, step=0.5):
        pts = np.asarray(path, float)
        tot = float(np.sum(np.linalg.norm(np.diff(pts, axis=0), axis=1)))
        return [arc_point(path, s) for s in np.arange(0, tot, step)]
    for key in ("channelMain",):
        bad = [q for q in poly_samples(L[key]["path"]) for pk in ("plotA", "plotB") if inside(q, L[pk]["bounds"], 0.2)]
        checks[f"{key}_outside_plots"] = not bad
    fork = L["channelBranch"]["path"][0]
    d_fork, _ = dist_to_polyline(np.array([fork[0]]), np.array([fork[1]]), L["channelMain"]["path"])
    checks["branch_forks_on_main"] = float(d_fork[0]) < 0.05
    bx = L["channelBranch"]["path"][0][0]
    checks["branch_is_plot_seam"] = L["plotA"]["bounds"][1][0] < bx < L["plotB"]["bounds"][0][0]
    end = L["channelMain"]["path"][-1]
    e_end = ((end[0] - res["center"][0]) / (res["size"][0] / 2)) ** 2 + ((end[1] - res["center"][1]) / (res["size"][1] / 2)) ** 2
    checks["channel_ends_in_reservoir"] = e_end <= 1.0
    d_ch, _ = dist_to_polyline(np.array([oc["center"][0]]), np.array([oc["center"][1]]), L["channelMain"]["path"])
    checks["channel_clear_of_outcrop"] = float(d_ch[0]) >= oc["baseRadiusM"] + 1.0

    # --- shed and road
    sh = L["shed"]
    walls = {o["wall"]: o for o in sh["openings"]}
    checks["shed_west_door_east_opening"] = walls.get("west", {}).get("kind") == "doorway" and walls.get("east", {}).get("kind") == "loading-opening"
    east_c = (sh["center"][0] + sh["size"][0] / 2, sh["center"][1] + walls["east"]["offsetM"])
    checks["road_starts_at_east_opening"] = math.dist(L["road"]["path"][0], east_c) <= 1.2
    checks["bench_east_wall_clear_of_opening"] = sh["bench"]["wall"] == "east" and abs(sh["bench"]["offsetM"] - walls["east"]["offsetM"]) >= (sh["bench"]["lengthM"] + walls["east"]["widthM"]) / 2
    checks["sun_reaches_east_eave_gap"] = "east" in sh["eaveGaps"] and 0 < w["lightingPhases"]["P3_cleared"]["sunAzDeg"] < 180

    # --- palmyras: on open ground, several in the bookend frame
    pal = L["palmyras"]["positions"]
    clash = []
    for q in pal:
        e = ((q[0] - res["center"][0]) / (res["size"][0] / 2)) ** 2 + ((q[1] - res["center"][1]) / (res["size"][1] / 2)) ** 2
        dch = min(float(dist_to_polyline(np.array([q[0]]), np.array([q[1]]), L[k]["path"])[0][0]) for k in ("channelMain", "channelBranch", "road"))
        if e < 1.15 or dch < 3.0 or any(inside(q, L[k]["bounds"], -1.0) for k in ("plotA", "plotB", "orchard")):
            clash.append(q)
    m["palmyras_in_frame0"] = sum(in_frame(q) for q in pal)
    checks["palmyras_clear"] = not clash
    checks["palmyras_in_frame0_ge4"] = m["palmyras_in_frame0"] >= 4

    # --- heroTor stays a distant landmark
    m["heroTor_m"] = round(math.dist(pb, L["heroTor"]["center"]), 1)
    checks["heroTor_distant"] = m["heroTor_m"] > 300

    m["poseB_eye_amsl"] = round(eye_b, 2)
    failed = [k for k, v in checks.items() if not v]
    print(json.dumps({"ok": not failed, "n": len(checks), "failed": failed, "metrics": m}))
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
