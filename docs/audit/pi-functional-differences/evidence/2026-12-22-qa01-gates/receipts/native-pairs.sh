#!/usr/bin/env bash
# Keep both compilation flags constant. Alternate order within the 32 fixed pairs.
ulimit -c 0
node --version
for sample in $(seq 1 32); do
  if (( sample % 2 )); then order='control serial'; else order='serial control'; fi
  for arm in $order; do
    flags=(--no-maglev --no-turbofan)
    if [[ $arm = serial ]]; then flags+=(--single-threaded-gc); fi
    node "${flags[@]}" /tmp/native-control.js
    printf 'sample=%s arm=%s exit=%s\n' "$sample" "$arm" "$?"
  done
done
grep . /sys/fs/cgroup/memory.events
