using System.Collections.Generic;
using ErBench;
using Xunit;

public sealed class SeqRng : IRng
{
    private readonly Queue<long> _values;
    public int Calls { get; private set; }
    public List<long> Maxes { get; } = new();
    public SeqRng(params long[] values) => _values = new Queue<long>(values);
    public long NextLong(long maxExclusive) { Calls++; Maxes.Add(maxExclusive); return _values.Dequeue(); }
}

public class SampleTests
{
    [Fact]
    public void Picks_by_cumulative_weight_in_list_order()
    {
        var r = new LootRoller(new[] { new LootEntry("a", 10, Rarity.Common), new LootEntry("b", 30, Rarity.Rare) }, 5);
        Assert.Equal("a", r.Roll(new SeqRng(9))!.Id);
        Assert.Equal("b", r.Roll(new SeqRng(10))!.Id);
        Assert.Equal(2, r.Pity);
    }

    [Fact]
    public void Save_format_basic()
    {
        var r = new LootRoller(new[] { new LootEntry("a", 1, Rarity.Common) }, 5);
        Assert.Equal("pity=0;", r.Save());
        r.Roll(new SeqRng(0));
        Assert.Equal("pity=1;a:1", r.Save());
    }
}
