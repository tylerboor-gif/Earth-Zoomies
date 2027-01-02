#!/bin/bash
# One square kilometre from nothing to finished files. usage: piece.sh <steps east of Chilesburg> <steps north> <Content/Place folder>
# FROM=s9_fields.py goes on from that step with what an earlier run left.
# Nothing in here is made by hand: everything follows from the laser scan, the photo from above and the map. KEEP=1 keeps the big files in between.
main() {   # read whole before it begins, so that this file may change while a piece is being made
cd "$(dirname "$0")"; export PIECE=$1_$2 OPENBLAS_NUM_THREADS=2; TOP=${3:-/tmp/place}; W=${SHOWCASE_WORK:-/home/user}/work/out/$PIECE; mkdir -p "$W"; LOG=$W/steps.log; : > "$LOG"; T0=$SECONDS
# the steps that hold whole pictures in memory (up to 6 GB) wait for each other when several pieces are made at the same time
step() { [[ -n "$FROM" && "$*" != *"$FROM"* ]] && return; FROM=; local t lock=; [[ "$*" =~ s7_|s8_|s9_|s9a_|s9b_|s10_|s11_|s12_|s13|s17_|s17b ]] && lock="flock ${SHOWCASE_WORK:-/home/user}/work/out/heavy.lock"
  t=$SECONDS; if $lock "$@" >> "$LOG" 2>&1; then echo "$PIECE $((SECONDS-t)) s  $*" | sed "s/python3 //" | tee -a "$W/times.txt"; else echo "$PIECE FAILED at: $*"; tail -5 "$LOG"; exit 1; fi; }
[ -n "$FROM" ] || : > "$W/times.txt"
step python3 s0_get.py
step python3 s1_lidar.py
step python3 s1_ground.py
step python3 s3_blocks.py
step python3 s3b_again.py
step python3 s3c_missing.py
step python3 s3d_big.py
step python3 s4_over.py
step python3 s6b_intensity.py
step python3 s7_feat.py
step python3 s8_class.py
# first the plain areas, then cars, then the plan that needs both
step env RAW=1 python3 s9_fields.py
step python3 s14_cars.py
step python3 s9a_plan.py
step python3 s17_marks.py
step python3 s17b_lanes.py
step python3 s9b_bridge.py
step env PLANNED=1 python3 s9_fields.py
# a path to every front door, which needs the height of the lawn there
step python3 s9c_paths.py
step env AGAIN=1 PLANNED=1 python3 s9_fields.py
step python3 s10_ground.py
step python3 s11_maps.py "$TOP/p_$PIECE"
step python3 s12_trees.py
step python3 s13_fence.py
step python3 s13b_learn.py
step python3 s13c_lines.py
step python3 s18_chimneys.py
step python3 s15_roofcolor.py
step python3 s11b_beds.py "$TOP/p_$PIECE"
step python3 assemble.py "$TOP"
[ -n "$KEEP" ] || { rm -f "$W"/{mosaic,prob,intensity,lidar}.npy "$W"/{masks,fence_seen}.npz; flock "$W/../heavy.lock" python3 tidy.py; }     # what assemble.py needs stays, packed, so that a new rule for houses or plants takes three minutes
echo "$PIECE done in $(((SECONDS-T0)/60)) min $(((SECONDS-T0)%60)) s"
}
main "$@"; exit
