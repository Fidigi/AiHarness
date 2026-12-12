#!/usr/bin/env bash
# Shared admission and report/input bounds; post-copy checks do not bound copy I/O.
coverage_partition_count() {
  local count=${CI_UNIT_PARTITIONS:-4}
  case "$count" in 4|6|8) printf '%s\n' "$count" ;; *) return 1 ;; esac
}

validate_coverage() {
  local directory=$1 bad entries
  [ -d "$directory" ] && [ ! -L "$directory" ] || return 1
  bad=$(find "$directory" -mindepth 1 \( \( ! -type f ! -type d \) -o \( -type f -links +1 \) \) -print -quit 2>/dev/null) || return 1
  [ -z "$bad" ] || return 1
  bad=$(find "$directory" -mindepth 25 -print -quit 2>/dev/null) || return 1
  [ -z "$bad" ] || return 1
  entries=$(find "$directory" -mindepth 1 -printf '.' 2>/dev/null | wc -c) || return 1
  [ "$entries" -le 10000 ] || return 1
  find "$directory" -type f -printf '%s\n' 2>/dev/null | awk '{ if ($1 > 67108864) invalid=1; total+=$1 } END { exit (invalid || total > 268435456) }'
}
