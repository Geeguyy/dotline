# Cuts a recorded lesson and proves it.   cut.py <the sound> <the answers, a table> <folder for the result>
# Only a row somebody answered with yes or edit is taken out. Each end of a cut moves to the quietest point near it, always inwards, so never more goes than was said yes to.
# ffmpeg cuts; then the result is held against the original, sample by sample: what was kept must be the same, no longer and no shorter, and no join may jump. If one of these fails there is no file.
import array, csv, os, re, subprocess, sys, wave

source, answers, out = sys.argv[1:4]
tmp, ffmpeg = os.environ["TMPDIR"], os.environ["DOTLINE_FFMPEG"]
NEAR, JUMP = 0.08, 0.12  # seconds an end may move · the most a join may jump, as a part of the loudest there can be
CLOCK = r"((?:\d{1,2}:)?\d{1,3}(?::\d{2})?(?:\.\d{1,3})?)"
ROW = re.compile(r"^\s*(?:[-*•]\s+|\d{1,3}[.)]\s+)?" + CLOCK + r"\s*(?:-|–|—|ถึง)\s*" + CLOCK)


def run(*args):
    subprocess.run([ffmpeg, "-hide_banner", "-loglevel", "error", "-nostdin", "-y", *args], check=True)


def read(path):
    with wave.open(path) as w:
        data = array.array("h", w.readframes(w.getnframes()))
        return data, w.getnchannels(), w.getframerate()


def seconds(text):
    total = 0.0
    for part in text.split(":"):
        total = total * 60 + float(part)
    return total


plain = os.path.join(tmp, "plain.wav")
run("-i", source, "-map", "0:a:0", "-c:a", "pcm_s16le", plain)
data, channels, rate = read(plain)
length = len(data) // channels


def loud(i):
    return max(abs(data[i * channels + c]) for c in range(channels))


def calm(at, step):
    """the quietest place from here inwards: over 2 ms, so that one zero in the middle of a word does not count"""
    wide, best, where = max(1, rate // 500), None, at
    for i in range(0, int(NEAR * rate), wide):
        k = at + step * i
        if not wide <= k < length - wide:
            break
        level = max(loud(j) for j in range(k - wide, k + wide, 4))
        if best is None or level < best:
            best, where = level, k
    # and there the sample nearest to nothing
    return min(range(max(0, where - wide), min(length, where + wide)), key=loud) if best is not None else at


cuts = []
with open(answers, encoding="utf-8-sig", newline="") as f:
    for row in list(csv.reader(f))[1:]:
        if row[-1] not in ("yes", "edit"):
            continue
        found = ROW.match(row[0].lstrip("'"))
        if not found:
            sys.exit(f"a row without two times: {row[0][:60]}")
        first, last = (int(round(seconds(t) * rate)) for t in found.groups())
        first, last = max(0, first), min(length, last)
        a = first if first == 0 else max(first, calm(first, 1))
        b = last if last == length else min(last, calm(last, -1))
        if b > a:
            cuts.append((a, b))
cuts.sort()
if any(y[0] < x[1] for x, y in zip(cuts, cuts[1:])):
    sys.exit("two cuts lie over each other")
kept, at = [], 0
for a, b in cuts + [(length, length)]:
    if a > at:
        kept.append((at, a))
    at = b
if not kept:
    sys.exit("nothing would be left of the lesson")

result = os.path.join(tmp, "lesson-cut.wav")
graph = ";".join(f"[0:a]atrim=start_sample={a}:end_sample={b},asetpts=PTS-STARTPTS[k{i}]" for i, (a, b) in enumerate(kept))
graph += ";" + "".join(f"[k{i}]" for i in range(len(kept))) + f"concat=n={len(kept)}:v=0:a=1[all]"
run("-i", plain, "-filter_complex", graph, "-map", "[all]", "-c:a", "pcm_s16le", "-map_metadata", "-1", "-fflags", "+bitexact", result)

made, made_channels, made_rate = read(result)
if (made_channels, made_rate) != (channels, rate) or len(made) // channels != sum(b - a for a, b in kept):
    sys.exit("the result is not as long as what was kept")
at = 0
for n, (a, b) in enumerate(kept):
    here = made[at * channels:(at + b - a) * channels]
    if here != data[a * channels:b * channels]:
        sys.exit(f"what was kept from {a / rate:.2f} to {b / rate:.2f} is not as it was")
    if n:
        jump = max(abs(made[at * channels + c] - made[(at - 1) * channels + c]) for c in range(channels)) / 32768
        print(f"join at {at / rate:.2f}: {jump:.3f}")
        if jump > JUMP:
            sys.exit(f"the join at {at / rate:.2f} jumps")
    at += b - a
os.replace(result, os.path.join(out, "lesson-cut.wav"))
print(f"kept {at / rate:.2f} of {length / rate:.2f} seconds, {len(cuts)} cuts, every kept sample as it was")
print("done 1")
