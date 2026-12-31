// Two tools written by hand for the made-up skill tests/fixtures/skills/lecture-tidy, in the place of the Tool Builder and the Tool Evaluator: what a test and a walk in the browser
// use instead of an AI. They are marked: their run says 'recorded' (an answer kept before, not an AI asked now), never 'live'. The code is real Python that runs in the box with ffmpeg.
import type { Agents } from '../../../server/made/build.ts';
import type { Test } from '../../../server/made/spec.ts';

const FIND_QUIET = `import re, subprocess

def run(inputs, files, out):
    rec = files.get('recording')
    if not rec:
        raise ValueError('no recording was given')
    least = inputs.get('least_seconds')
    if isinstance(least, bool) or not isinstance(least, (int, float)) or least <= 0:
        raise ValueError('least_seconds must be a number above 0')
    said = subprocess.run(['ffmpeg', '-hide_banner', '-nostats', '-i', rec, '-af', 'volumedetect', '-f', 'null', '-'], capture_output=True, text=True).stderr
    mean = re.search(r'mean_volume: (-?[0-9.]+) dB', said)
    if not mean:
        raise ValueError('the recording has no sound to measure')
    room = round(float(mean.group(1)) - 12, 1)
    said = subprocess.run(['ffmpeg', '-hide_banner', '-nostats', '-i', rec, '-af', 'silencedetect=noise=%sdB:d=%s' % (room, least), '-f', 'null', '-'], capture_output=True, text=True).stderr
    starts = [float(x) for x in re.findall(r'silence_start: (-?[0-9.]+)', said)]
    ends = [float(x) for x in re.findall(r'silence_end: (-?[0-9.]+)', said)]
    spans = [{'start': round(max(0.0, a), 3), 'end': round(b, 3)} for a, b in zip(starts, ends)]
    return {'spans': spans, 'room_db': room}
`;

const KEEP_SPANS = `import json, subprocess

def seconds(path):
    said = subprocess.run(['ffprobe', '-v', 'error', '-show_entries', 'format=duration', '-of', 'default=nw=1:nk=1', path], capture_output=True, text=True)
    return float(said.stdout.strip())

def rate(path):
    said = subprocess.run(['ffprobe', '-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=r_frame_rate', '-of', 'default=nw=1:nk=1', path], capture_output=True, text=True).stdout.strip()
    a, b = (said or '25/1').split('/')
    return float(a) / float(b or 1)

def run(inputs, files, out):
    rec = files.get('recording')
    if not rec:
        raise ValueError('no recording was given')
    remove = inputs.get('remove')
    if isinstance(remove, str):
        try:
            remove = json.loads(remove)
        except ValueError:
            remove = None
    if not isinstance(remove, list) or not all(isinstance(s, dict) and isinstance(s.get('start'), (int, float)) and isinstance(s.get('end'), (int, float)) and s['start'] < s['end'] for s in remove):
        raise ValueError('remove must be a list of {start, end} with start before end')
    before = seconds(rec)
    cut, at = [], 0.0
    for s in sorted(remove, key=lambda s: s['start']):
        a, b = max(at, s['start']), min(before, s['end'])
        if b > a:
            cut.append((a, b))
            at = b
    keep, at = [], 0.0
    for a, b in cut:
        if a > at:
            keep.append((at, a))
        at = b
    if at < before:
        keep.append((at, before))
    if not keep:
        raise ValueError('every second would be removed')
    chosen = '+'.join('between(t,%.3f,%.3f)' % k for k in keep)
    export = 'export.mp4'
    done = subprocess.run(['ffmpeg', '-hide_banner', '-nostdin', '-loglevel', 'error', '-i', rec, '-vf', "select='%s',setpts=N/FRAME_RATE/TB" % chosen, '-af', "aselect='%s',asetpts=N/SR/TB" % chosen, '-pix_fmt', 'yuv420p', '-y', out + '/' + export], capture_output=True, text=True)
    if done.returncode != 0:
        raise ValueError('ffmpeg could not write the new version: ' + done.stderr[-300:])
    after = seconds(out + '/' + export)
    expected = before - sum(b - a for a, b in cut)
    return {'export': export, 'seconds_before': round(before, 3), 'seconds_after': round(after, 3), 'difference_frames': round(abs(expected - after) * rate(rec))}
`;

export const HAND_CODE: Record<string, string> = { 'find-quiet': FIND_QUIET, 'keep-spans': KEEP_SPANS };
const BUILDER: Record<string, Test[]> = {
  'find-quiet': [{ id: 'b1', name: 'a tone has no quiet span', by: 'builder', given: { recording: { make: 'video', seconds: 2 }, least_seconds: 1 }, expect: [{ of: 'spans', is: 'equals', value: [] }] }],
  'keep-spans': [{ id: 'b1', name: 'the new version is written', by: 'builder', given: { recording: { make: 'video', seconds: 3 }, remove: [{ start: 1, end: 2 }] }, expect: [{ of: 'export', is: 'exists' }] }],
};
const EVALUATOR: Record<string, Test[]> = {
  'find-quiet': [
    { id: 'e1', name: 'usual: a recording with sound gives spans and a room tone', by: 'evaluator', given: { recording: { make: 'video', seconds: 3 }, least_seconds: 1.2 }, expect: [{ of: 'spans', is: 'exists' }, { of: 'room_db', is: 'exists' }] },
    { id: 'e2', name: 'edge: a recording shorter than the shortest span has none', by: 'evaluator', given: { recording: { make: 'sound', seconds: 0.5 }, least_seconds: 1 }, expect: [{ of: 'spans', is: 'equals', value: [] }] },
    { id: 'e3', name: 'wrong: a shortest span of 0 is refused plainly', by: 'evaluator', given: { recording: { make: 'video', seconds: 1 }, least_seconds: 0 }, expect: [{ of: 'error', is: 'fails', value: 'least_seconds' }] },
  ],
  'keep-spans': [
    { id: 'e1', name: 'usual: one second out of four leaves three', by: 'evaluator', given: { recording: { make: 'video', seconds: 4 }, remove: [{ start: 1, end: 2 }] }, expect: [{ of: 'export', is: 'seconds', value: 3, within: 0.25 }, { of: 'seconds_before', is: 'near', value: 4, within: 0.1 }] },
    { id: 'e2', name: 'edge: nothing to remove keeps the whole length', by: 'evaluator', given: { recording: { make: 'video', seconds: 2 }, remove: [] }, expect: [{ of: 'seconds_after', is: 'near', value: 2, within: 0.25 }] },
    { id: 'e3', name: 'wrong: spans that are not a list are refused plainly', by: 'evaluator', given: { recording: { make: 'video', seconds: 1 }, remove: 'the middle' }, expect: [{ of: 'error', is: 'fails', value: 'remove must be a list' }] },
  ],
};
/** the agents for useAgents (server/made/build.ts): code and tests by the id of the tool; a tool they do not know gets code that refuses, so that nothing passes by chance.
 *  broken: the first writing of these ids is wrong, so that a repair happens (the second writing is the right code) */
export function handAgents({ broken = [] as string[] } = {}): Agents & { asked: { tool: string; repair: boolean }[] } {
  const asked: { tool: string; repair: boolean }[] = [];
  return {
    evidence: 'recorded', asked,
    async writeTool(_c, a) {
      const id = a.spec.id, repair = Boolean(a.failures?.length); asked.push({ tool: id, repair });
      const code = HAND_CODE[id] ?? "def run(inputs, files, out):\n    raise ValueError('no code was written by hand for this tool')\n";
      return { code: broken.includes(id) && !repair ? code.replace("round(max(0.0, a), 3)", "round(max(0.0, a), 3) + 'x'").replace("'export': export", "'export': 'nothing.mp4'") : code, tests: repair ? [] : BUILDER[id] ?? [] };
    },
    async writeTests(_c, a) { return { tests: EVALUATOR[a.spec.id] ?? [] }; },
  };
}
