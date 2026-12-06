#!/usr/bin/env bash
# Renders native masters (not upscaled). Logs elapsed time per shot for ASSET_PROVENANCE.md.
set -u
B="${BLENDER:-/c/Users/UPESH CHOWDARY/kairos-tools/blender-5.3.0-windows-x64/blender.exe}"
HERE="$(cd "$(dirname "$0")" && pwd)"
O="${1:-$HERE/../../../artifacts/frontend/renders/masters}"
mkdir -p "$O"
run() { # shot res extra...
  local shot=$1 res=$2; shift 2
  local t0=$(date +%s)
  "$B" -b --factory-startup --python "$HERE/kairos_paddy_world.py" -- --shot "$shot" --res "$res" --samples 128 --out "$O" "$@" > "$O/${shot}_${res}.log" 2>&1
  echo "$shot $res exit=$? seconds=$(( $(date +%s) - t0 ))" | tee -a "$O/render_times.txt"
}
run hero 3840x2160 --depth
run aerial 3840x2160 --export-plots
run harvest 3840x2160 --depth
run canopy 3840x2160 --depth
run water 3840x2160 --depth
run hero_portrait 1440x2560 --depth
run harvest_portrait 1440x2560
