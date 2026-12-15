using System;
using System.Collections.Generic;

namespace ErBench;

public enum Rarity { Common = 0, Rare = 1, Epic = 2, Legendary = 3 }

public sealed record LootEntry(string Id, long Weight, Rarity Rarity, int MaxPerRun = 0);

public interface IRng
{
    /// <summary>Returns a value in [0, maxExclusive).</summary>
    long NextLong(long maxExclusive);
}

// Public API below is fixed (hidden tests compile against it). Implement the bodies per TASK.md.
public sealed class LootRoller
{
    public LootRoller(IReadOnlyList<LootEntry> entries, int pityThreshold) => throw new NotImplementedException();

    public int Pity => throw new NotImplementedException();

    public int CountOf(string id) => throw new NotImplementedException();

    public LootEntry? Roll(IRng rng) => throw new NotImplementedException();

    public IReadOnlyList<LootEntry> RollBatch(IRng rng, int count) => throw new NotImplementedException();

    public string Save() => throw new NotImplementedException();

    public void Load(string data) => throw new NotImplementedException();
}
