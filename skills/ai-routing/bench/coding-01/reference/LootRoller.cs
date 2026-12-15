using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Text;

namespace ErBench;

public enum Rarity { Common = 0, Rare = 1, Epic = 2, Legendary = 3 }
public sealed record LootEntry(string Id, long Weight, Rarity Rarity, int MaxPerRun = 0);
public interface IRng { long NextLong(long maxExclusive); }

public sealed class LootRoller
{
    private static readonly char[] Reserved = { ':', ',', ';', '=' };
    private readonly LootEntry[] _entries;
    private readonly int _threshold;
    private Dictionary<string, int> _counts = new(StringComparer.Ordinal);

    public LootRoller(IReadOnlyList<LootEntry> entries, int pityThreshold)
    {
        if (entries == null) throw new ArgumentNullException(nameof(entries));
        var seen = new HashSet<string>(StringComparer.Ordinal);
        foreach (var e in entries)
        {
            if (e == null || string.IsNullOrEmpty(e.Id) || e.Id.IndexOfAny(Reserved) >= 0 || e.Weight < 0 || e.MaxPerRun < 0 || !seen.Add(e.Id))
                throw new ArgumentException("invalid entry", nameof(entries));
        }
        if (pityThreshold < 1) throw new ArgumentOutOfRangeException(nameof(pityThreshold));
        _entries = entries.ToArray();
        _threshold = pityThreshold;
    }

    public int Pity { get; private set; }
    public int CountOf(string id) => id != null && _counts.TryGetValue(id, out var c) ? c : 0;

    private List<LootEntry> Pool()
    {
        var eligible = _entries.Where(e => e.Weight > 0 && (e.MaxPerRun == 0 || CountOf(e.Id) < e.MaxPerRun)).ToList();
        if (Pity >= _threshold)
        {
            var high = eligible.Where(e => e.Rarity >= Rarity.Epic).ToList();
            if (high.Count > 0) return high;
        }
        return eligible;
    }

    public LootEntry? Roll(IRng rng)
    {
        if (rng == null) throw new ArgumentNullException(nameof(rng));
        var pool = Pool();
        if (pool.Count == 0) return null;
        long total = 0;
        foreach (var e in pool) total = checked(total + e.Weight);
        long r = rng.NextLong(total);
        if (r < 0 || r >= total) throw new InvalidOperationException("rng out of range");
        long run = 0;
        foreach (var e in pool)
        {
            run += e.Weight;
            if (r < run)
            {
                _counts[e.Id] = CountOf(e.Id) + 1;
                Pity = e.Rarity >= Rarity.Epic ? 0 : Pity + 1;
                return e;
            }
        }
        throw new InvalidOperationException("unreachable");
    }

    public IReadOnlyList<LootEntry> RollBatch(IRng rng, int count)
    {
        if (rng == null) throw new ArgumentNullException(nameof(rng));
        if (count < 0) throw new ArgumentOutOfRangeException(nameof(count));
        var res = new List<LootEntry>();
        for (int i = 0; i < count; i++) { var e = Roll(rng); if (e == null) break; res.Add(e); }
        return res;
    }

    public string Save()
    {
        var sb = new StringBuilder().Append("pity=").Append(Pity.ToString(CultureInfo.InvariantCulture)).Append(';');
        sb.Append(string.Join(",", _counts.Where(k => k.Value > 0).OrderBy(k => k.Key, StringComparer.Ordinal)
            .Select(k => k.Key + ":" + k.Value.ToString(CultureInfo.InvariantCulture))));
        return sb.ToString();
    }

    private static int Num(string s)
    {
        if (s.Length == 0 || s.Any(ch => ch < '0' || ch > '9')) throw new FormatException();
        if (!int.TryParse(s, NumberStyles.None, CultureInfo.InvariantCulture, out var v)) throw new FormatException();
        return v;
    }

    public void Load(string data)
    {
        if (data == null) throw new ArgumentNullException(nameof(data));
        if (!data.StartsWith("pity=", StringComparison.Ordinal)) throw new FormatException();
        int semi = data.IndexOf(';');
        if (semi < 0) throw new FormatException();
        int pity = Num(data.Substring(5, semi - 5));
        var rest = data.Substring(semi + 1);
        var counts = new Dictionary<string, int>(StringComparer.Ordinal);
        if (rest.Length > 0)
        {
            foreach (var item in rest.Split(','))
            {
                int colon = item.IndexOf(':');
                if (colon <= 0) throw new FormatException();
                var id = item.Substring(0, colon);
                var num = item.Substring(colon + 1);
                if (id.IndexOfAny(Reserved) >= 0) throw new FormatException();
                int c = Num(num);
                if (c == 0 || !counts.TryAdd(id, c)) throw new FormatException();
            }
        }
        Pity = pity;
        _counts = counts;
    }
}
