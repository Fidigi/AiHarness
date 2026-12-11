// Synthetic control for a future, separately approved V8 measurement. No profiler here.
import assert from 'node:assert/strict';

export async function finish(row, state) {
  try {
    const value = row.left ? await (async () => {
      if (row.reject) throw new Error('left');
      return 1;
    })() : await (row.reject ? Promise.reject(new Error('right')) : Promise.resolve(2));
    state.value = value;
    state.truncated ||= row.truncate;
    if (state.status === 'running') {
      state.status = value === 1 ? 'left' : 'right';
    }
  } catch (error) {
    state.error = error.message;
  }
}

// Derive visits from postconditions; do not insert counting statements inside the guard.
export async function checkOracle() {
  const counts = { calls: 0, rejected: 0, reached: 0, consequent: 0, absentElse: 0 };
  for (const left of [true, false]) for (let i = 0; i < 5; i++) {
    const row = { left, reject: i === 4, truncate: i === 1 };
    const stopped = !left && i === 3;
    const state = { status: stopped ? 'stopped' : 'running', truncated: i === 2 };
    await finish(row, state);
    counts.calls++;
    if (row.reject) {
      assert.equal(state.error, left ? 'left' : 'right');
      assert.equal(state.value, undefined);
      assert.equal(state.status, 'running');
      counts.rejected++;
    } else {
      assert.equal(state.error, undefined);
      assert.equal(state.value, left ? 1 : 2);
      assert.equal(state.status, stopped ? 'stopped' : left ? 'left' : 'right');
      counts.reached++;
      if (state.status === 'stopped') counts.absentElse++;
      else counts.consequent++;
    }
  }
  assert.deepEqual(counts, { calls: 10, rejected: 2, reached: 8, consequent: 7, absentElse: 1 });
  return counts;
}
