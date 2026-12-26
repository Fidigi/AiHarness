#!/usr/bin/env bash
# Diagnostic only. One fixed series; every nonzero exit is counted.
ulimit -c 0
node --version
bun --version
for sample in $(seq 1 28); do
  case $((sample % 3)) in
    1) order='node gc bun' ;;
    2) order='gc bun node' ;;
    0) order='bun node gc' ;;
  esac
  for arm in $order; do
    case $arm in
      node) node /tmp/native-control.js ;;
      gc) node --single-threaded-gc /tmp/native-control.js ;;
      bun) bun /tmp/native-control.js ;;
    esac
    printf 'sample=%s arm=%s exit=%s\n' "$sample" "$arm" "$?"
  done
done
grep . /sys/fs/cgroup/memory.events
