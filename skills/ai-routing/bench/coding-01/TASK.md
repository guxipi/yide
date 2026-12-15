# Task: implement `LootRoller` (C#, .NET 8, no external packages)

Work only inside the current directory. Implement the method bodies in `Loot/LootRoller.cs`. Do not change the public API (type names, member signatures, namespace) — a hidden xunit test suite compiles against it and decides the score. You may add private members and extra files inside `Loot/`. You may add your own tests in `Loot.Tests/`. Build and test with `dotnet test` from this directory's `Loot.Tests` folder (packages are already restored; work offline).

When finished, reply with a short report: what you implemented, anything in the spec you found ambiguous and how you resolved it, and whether your own tests pass.

## Rules

1. **Constructor** `LootRoller(entries, pityThreshold)`
   - `entries == null` → `ArgumentNullException`.
   - `ArgumentException` if any entry has: `Weight < 0`; `MaxPerRun < 0`; `Id` null or empty; `Id` containing any of the characters `:` `,` `;` `=`; or an `Id` equal (ordinal) to an earlier entry's.
   - `pityThreshold < 1` → `ArgumentOutOfRangeException`.
   - The entry list is copied; later changes to the caller's list do not affect the roller.
2. **State**: `Pity` (starts at 0) and a per-id count (starts at 0). `CountOf(id)` returns the count for any id, 0 if never seen (including ids that are not in `entries`).
3. **Eligible** entry: `Weight > 0` and (`MaxPerRun == 0` or `CountOf(Id) < MaxPerRun`).
4. **Pool**: if `Pity >= pityThreshold` and at least one eligible entry has `Rarity >= Epic`, the pool is the eligible entries with `Rarity >= Epic`; otherwise the pool is all eligible entries.
5. **Roll(rng)**
   - `rng == null` → `ArgumentNullException`.
   - Empty pool → return `null`, state unchanged, and `rng` must not be called.
   - Otherwise `total` = sum of pool weights (fits in `long`). Call `rng.NextLong(total)` exactly once. If the returned value is outside `[0, total)` → `InvalidOperationException` and state unchanged.
   - Walk the pool in the original `entries` order keeping a running sum of weights; pick the first entry whose running sum is greater than the returned value.
   - After a pick: that id's count goes up by 1; if the picked `Rarity >= Epic` then `Pity = 0`, else `Pity` goes up by 1.
6. **RollBatch(rng, count)**: `rng == null` → `ArgumentNullException`; `count < 0` → `ArgumentOutOfRangeException`. Roll up to `count` times, stop at the first `null`, return the picked entries in order (possibly empty).
7. **Save()** returns `pity=<n>;<id>:<count>,<id>:<count>...`
   - Only ids with count > 0, sorted by ordinal string comparison (`StringComparer.Ordinal`).
   - With no counts the result is `pity=<n>;` (the semicolon stays).
   - Numbers are plain decimal digits (invariant culture).
8. **Load(data)** replaces the whole state from a string produced by `Save()`.
   - `data == null` → `ArgumentNullException`.
   - Anything that is not exactly the Save format → `FormatException`, and the roller's state is left exactly as it was before the call (atomic). That includes: missing `pity=` or missing `;`; a number that is empty, has a sign, has whitespace, has non-digit characters, or does not fit in `int`; a count of 0; an empty id; an id containing one of `:` `,` `;` `=`; the same id twice; empty items (e.g. `a:1,,b:2` or a trailing comma); any leading or trailing whitespace.
   - Leading zeros in numbers are accepted (`pity=007;a:01` is valid).
   - Ids that are not in `entries` are kept: `CountOf` returns their count and `Save()` writes them back.
   - A loaded count above an entry's `MaxPerRun` is allowed; that entry is simply not eligible.
