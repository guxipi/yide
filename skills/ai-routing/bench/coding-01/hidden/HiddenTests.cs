using System;
using System.Collections.Generic;
using System.Globalization;
using System.Threading;
using ErBench;
using Xunit;

public class HiddenTests
{
    static LootEntry E(string id, long w, Rarity r, int max = 0) => new(id, w, r, max);
    static LootRoller Basic(int th = 3) => new(new[] { E("c", 70, Rarity.Common), E("r", 20, Rarity.Rare), E("e", 9, Rarity.Epic), E("l", 1, Rarity.Legendary) }, th);

    [Fact] public void Ctor_null_entries() => Assert.Throws<ArgumentNullException>(() => new LootRoller(null!, 3));
    [Fact] public void Ctor_bad_threshold() => Assert.Throws<ArgumentOutOfRangeException>(() => new LootRoller(new[] { E("a", 1, Rarity.Common) }, 0));
    [Theory]
    [InlineData("", 1L, 0)] [InlineData("a:b", 1L, 0)] [InlineData("a,b", 1L, 0)] [InlineData("a;b", 1L, 0)] [InlineData("a=b", 1L, 0)]
    [InlineData("a", -1L, 0)] [InlineData("a", 1L, -1)]
    public void Ctor_rejects_bad_entry(string id, long w, int max) => Assert.Throws<ArgumentException>(() => new LootRoller(new[] { E(id, w, Rarity.Common, max) }, 3));
    [Fact] public void Ctor_rejects_duplicate_id() => Assert.Throws<ArgumentException>(() => new LootRoller(new[] { E("a", 1, Rarity.Common), E("a", 2, Rarity.Rare) }, 3));
    [Fact] public void Ctor_ids_are_case_sensitive()
    {
        var r = new LootRoller(new[] { E("a", 1, Rarity.Common), E("A", 1, Rarity.Common) }, 3);
        r.Roll(new SeqRng(1));
        Assert.Equal(1, r.CountOf("A")); Assert.Equal(0, r.CountOf("a"));
    }
    [Fact] public void Ctor_copies_list()
    {
        var list = new List<LootEntry> { E("a", 1, Rarity.Common) };
        var r = new LootRoller(list, 3);
        list.Clear();
        Assert.Equal("a", r.Roll(new SeqRng(0))!.Id);
    }

    [Fact] public void Roll_null_rng() => Assert.Throws<ArgumentNullException>(() => Basic().Roll(null!));
    [Fact] public void Roll_boundaries_and_total()
    {
        var r = Basic(100); var g = new SeqRng(69, 70, 89, 90, 98, 99);
        var ids = new List<string>(); for (int i = 0; i < 6; i++) ids.Add(r.Roll(g)!.Id);
        Assert.Equal(new[] { "c", "r", "r", "e", "e", "l" }, ids);
        Assert.All(g.Maxes, m => Assert.Equal(100, m));
        Assert.Equal(6, g.Calls);
    }
    [Fact] public void Zero_weight_never_in_pool()
    {
        var r = new LootRoller(new[] { E("z", 0, Rarity.Legendary), E("a", 5, Rarity.Common) }, 1);
        var g = new SeqRng(0, 0, 0);
        Assert.Equal("a", r.Roll(g)!.Id);
        Assert.Equal("a", r.Roll(g)!.Id); // pity>=1 but the only Epic+ entry has weight 0 -> falls back to all eligible
        Assert.Equal(5, g.Maxes[1]);
        Assert.Equal(2, r.Pity);
    }
    [Fact] public void Empty_pool_returns_null_without_calling_rng()
    {
        var r = new LootRoller(new[] { E("a", 5, Rarity.Common, 1) }, 3);
        var g = new SeqRng(0);
        Assert.NotNull(r.Roll(g));
        Assert.Null(r.Roll(g));
        Assert.Equal(1, g.Calls); Assert.Equal(1, r.Pity); Assert.Equal(1, r.CountOf("a"));
    }
    [Fact] public void Rng_out_of_range_throws_and_keeps_state()
    {
        var r = Basic();
        Assert.Throws<InvalidOperationException>(() => r.Roll(new SeqRng(100)));
        Assert.Throws<InvalidOperationException>(() => r.Roll(new SeqRng(-1)));
        Assert.Equal("pity=0;", r.Save());
    }
    [Fact] public void MaxPerRun_removes_entry_and_shrinks_total()
    {
        var r = new LootRoller(new[] { E("a", 10, Rarity.Common, 1), E("b", 30, Rarity.Common) }, 99);
        var g = new SeqRng(0, 0);
        Assert.Equal("a", r.Roll(g)!.Id);
        Assert.Equal("b", r.Roll(g)!.Id);
        Assert.Equal(new long[] { 40, 30 }, g.Maxes);
    }
    [Fact] public void Pity_restricts_pool_then_resets()
    {
        var r = Basic(2); var g = new SeqRng(0, 0, 8, 9, 0);
        r.Roll(g); r.Roll(g);                       // two commons -> pity 2
        Assert.Equal("e", r.Roll(g)!.Id);           // pool = e(9)+l(1), total 10, r=8 -> e
        Assert.Equal(10, g.Maxes[2]); Assert.Equal(0, r.Pity);
        Assert.Equal("c", r.Roll(g)!.Id);           // back to full pool (total 100), r=9 -> c
        Assert.Equal(100, g.Maxes[3]); Assert.Equal(1, r.Pity);
    }
    [Fact] public void Pity_falls_back_when_no_high_rarity_eligible_and_keeps_counting()
    {
        var r = new LootRoller(new[] { E("c", 10, Rarity.Common), E("e", 10, Rarity.Epic, 1) }, 1);
        var g = new SeqRng(10, 0, 0, 0);
        Assert.Equal("e", r.Roll(g)!.Id);           // e used up
        Assert.Equal("c", r.Roll(g)!.Id);           // pity 1
        Assert.Equal("c", r.Roll(g)!.Id);           // pity>=1, no Epic eligible -> all eligible, pity keeps growing
        Assert.Equal(new long[] { 20, 10, 10 }, g.Maxes);
        Assert.Equal(2, r.Pity);
    }
    [Fact] public void Large_weights_use_long()
    {
        long big = 3_000_000_000L;
        var r = new LootRoller(new[] { E("a", big, Rarity.Common), E("b", big, Rarity.Common) }, 9);
        var g = new SeqRng(big);
        Assert.Equal("b", r.Roll(g)!.Id);
        Assert.Equal(2 * big, g.Maxes[0]);
    }

    [Fact] public void Batch_args() { Assert.Throws<ArgumentNullException>(() => Basic().RollBatch(null!, 1)); Assert.Throws<ArgumentOutOfRangeException>(() => Basic().RollBatch(new SeqRng(), -1)); }
    [Fact] public void Batch_stops_at_empty_pool()
    {
        var r = new LootRoller(new[] { E("a", 1, Rarity.Common, 2) }, 9); var g = new SeqRng(0, 0, 0, 0);
        var got = r.RollBatch(g, 4);
        Assert.Equal(2, got.Count); Assert.Equal(2, g.Calls);
        Assert.Empty(r.RollBatch(g, 0)); Assert.Empty(r.RollBatch(g, 3));
    }

    [Fact] public void Save_sorts_ordinal_and_skips_zero()
    {
        var r = new LootRoller(new[] { E("b", 1, Rarity.Common), E("B", 1, Rarity.Common), E("a", 1, Rarity.Common), E("_x", 1, Rarity.Common), E("never", 0, Rarity.Common) }, 99);
        var g = new SeqRng(0, 1, 2, 3, 0);
        for (int i = 0; i < 5; i++) r.Roll(g);
        Assert.Equal("pity=5;B:1,_x:1,a:1,b:2", r.Save());
    }
    [Fact] public void Save_is_culture_invariant()
    {
        var old = Thread.CurrentThread.CurrentCulture;
        try
        {
            Thread.CurrentThread.CurrentCulture = new CultureInfo("ar-SA");
            var r = Basic(99); r.Load("pity=12;c:34");
            Assert.Equal("pity=12;c:34", r.Save());
        }
        finally { Thread.CurrentThread.CurrentCulture = old; }
    }
    [Fact] public void Load_roundtrip_keeps_unknown_ids()
    {
        var r = Basic(); r.Load("pity=007;zzz:5,c:01");
        Assert.Equal(7, r.Pity); Assert.Equal(5, r.CountOf("zzz")); Assert.Equal(1, r.CountOf("c")); Assert.Equal(0, r.CountOf("nope"));
        Assert.Equal("pity=7;c:1,zzz:5", r.Save());
    }
    [Fact] public void Load_replaces_whole_state()
    {
        var r = Basic(99); r.Roll(new SeqRng(0)); r.Roll(new SeqRng(70));
        r.Load("pity=0;");
        Assert.Equal(0, r.CountOf("c")); Assert.Equal(0, r.CountOf("r")); Assert.Equal("pity=0;", r.Save());
    }
    [Fact] public void Load_count_above_max_makes_entry_ineligible()
    {
        var r = new LootRoller(new[] { E("a", 10, Rarity.Common, 1), E("b", 30, Rarity.Common) }, 99);
        r.Load("pity=0;a:5");
        var g = new SeqRng(0);
        Assert.Equal("b", r.Roll(g)!.Id); Assert.Equal(30, g.Maxes[0]);
    }
    [Fact] public void Load_null() => Assert.Throws<ArgumentNullException>(() => Basic().Load(null!));
    [Theory]
    [InlineData("")] [InlineData("pity=3")] [InlineData("pity=;")] [InlineData("pity=-1;")] [InlineData("pity=+1;")] [InlineData("pity= 1;")]
    [InlineData("pity=1; ")] [InlineData(" pity=1;")] [InlineData("pity=1;\n")] [InlineData("Pity=1;")] [InlineData("pity=1x;")]
    [InlineData("pity=99999999999;")] [InlineData("pity=1;a:0")] [InlineData("pity=1;a:")] [InlineData("pity=1;:1")] [InlineData("pity=1;a")]
    [InlineData("pity=1;a:1,")] [InlineData("pity=1;a:1,,b:2")] [InlineData("pity=1;a:1,a:2")] [InlineData("pity=1;a:1;b:2")] [InlineData("pity=1;a:1:2")]
    [InlineData("pity=1;a=b:1")] [InlineData("pity=1;a:1, b:2x")] [InlineData("pity=1;a:99999999999")] [InlineData("pity=1;a:-1")] [InlineData("pity=1;a:1.0")]
    [InlineData("pity=١;")]
    public void Load_rejects_malformed_atomically(string data)
    {
        var r = Basic(99); r.Load("pity=4;c:2,zzz:9");
        Assert.Throws<FormatException>(() => r.Load(data));
        Assert.Equal("pity=4;c:2,zzz:9", r.Save());
    }
}
