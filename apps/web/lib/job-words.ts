// What the analysis is doing, and why it stopped, in plain words.
import type { FailureCode, JobStatus } from '@rea-studio/pipeline/contracts';

const n = (value: number) => value.toLocaleString('en-US');

/** A step of the analysis. When the analyzer counts, `count` says where it is and `done` of `of` draws it. The words stay the same all through a step, so they're read out once. */
export interface Doing { words: string; count?: string; done?: number; of?: number }

/**
 * The analyzer names its phases and writes a line for each. Those are for its developers, so this page says the same
 * thing its own way. Null for lines that say nothing new to a visitor.
 */
export function doing(progress: JobStatus['progress']): Doing | null {
  const said = progress?.message.trim() ?? '';
  const phase = progress?.phase ?? '';
  const count = /(\d+)\/(\d+)/u.exec(said);
  const [done, of] = [Number(count?.[1]), Number(count?.[2])];
  if (/^(?:process_javascript_artifact_metadata|parse_javascript_source)$/u.test(phase) || /^(?:Parsing and projecting|Processing metadata for) /u.test(said))
    return { words: 'Reading the code', ...(count ? { count: `file ${n(done)} of ${n(of)}`, done, of } : {}) };
  if (/^javascript_worker_/u.test(phase)) return null;
  if (phase === 'parse_javascript_sources') return { words: 'Reading the code' };
  if (phase === 'analyze_javascript_application' || phase === 'read_javascript_artifacts') return { words: 'Listing the app’s files' };
  if (/^(?:build|seal)_.*graph$/u.test(phase)) return { words: 'Working out how the parts connect' };
  if (/^(?:validate|create|seal|hash)_/u.test(phase)) return { words: 'Checking the evidence and saving the map' };
  if (/^Reading the program's headers/u.test(said)) return { words: 'Finding out what kind of program this is' };
  if (/^Reading \.NET metadata/u.test(said)) return { words: 'Reading its classes, methods and calls' };
  if (/^call graph: /u.test(said) && count) return { words: 'Following which function calls which', count: `${n(done)} of ${n(of)}`, done, of };
  if (/Ghidra/u.test(said)) return { words: 'Taking the machine code apart. This is the longest step' };
  const classes = /^decompiling methods of (\d+) classes$/u.exec(said);
  if (classes) return { words: `Reading the code of ${n(Number(classes[1]))} classes. This is the longest step` };
  if (/JADX/u.test(said)) return { words: 'Turning the app back into readable code' };
  if (/^tracing references/u.test(said)) return { words: 'Following which class uses which' };
  if (/method body is unavailable/u.test(said)) return null;
  return said ? { words: said.replace(/[.…]+$/u, '') } : null;
}

/** What happens to an app in line. */
export function queueWords(ahead: number | undefined): string {
  if (ahead === undefined) return 'Apps are read one at a time, so there may be one ahead of yours…';
  if (ahead <= 0) return 'It’s next…';
  return `${ahead === 1 ? 'One app is' : `${n(ahead)} apps are`} ahead of yours. They’re read one at a time, and a big one can take up to half an hour…`;
}

export interface Failure { heading: string; text: string; tryLocal: boolean }
const OURS: Failure = { heading: 'Something broke on our side', text: 'It’s nothing to do with your file. The server deletes it within a day at the latest. Try again later, or analyze it on your own computer.', tryLocal: true };
const FAILURES: Record<FailureCode, Failure> = {
  timeout: { heading: 'This app took too long', text: 'We stop after 30 minutes, and this app needed longer. Uploading it again would end the same way. On your own computer there’s no time limit.', tryLocal: true },
  input_limit_exceeded: { heading: 'This app is too big', text: 'It has too many files, or gets too large once unpacked. On your own computer there’s no such limit.', tryLocal: true },
  out_of_memory: { heading: 'This app needs more memory', text: 'Reading it took more memory than our server gives one app. Your own computer may have enough.', tryLocal: true },
  output_limit_exceeded: { heading: 'This map got too big', text: 'The app was read, but its map came out larger than we can send. You can make it on your own computer.', tryLocal: true },
  invalid_input: { heading: 'We couldn’t read this file', text: 'It may be damaged, or a different kind of file than its name says. If the app works on your computer, make sure you picked the app’s own file and not its installer.', tryLocal: false },
  analysis_failed: { heading: 'The analyzer couldn’t finish this app', text: 'Uploading the same file again won’t help. Analyzing it on your own computer shows the full error.', tryLocal: true },
  upload_expired: { heading: 'This app waited too long', text: 'It was in line for a day, so its file has been deleted. Please upload it again.', tryLocal: true },
  storage_unavailable: OURS,
  progress_unavailable: OURS,
  server: OURS,
};

export function failureWords({ error = '', errorCode }: Pick<JobStatus, 'error' | 'errorCode'>): Failure {
  if (errorCode && Object.hasOwn(FAILURES, errorCode)) return FAILURES[errorCode];
  // An upload server from before it sent codes puts them in the text, or has its own words for them.
  const code = /\(([a-z_]+)\)/u.exec(error)?.[1]
    ?? (/larger than this server accepts/u.test(error) ? 'input_limit_exceeded' : /more memory/u.test(error) ? 'out_of_memory' : /result limit/u.test(error) ? 'output_limit_exceeded' : /valid application file/u.test(error) ? 'invalid_input' : 'server');
  return Object.hasOwn(FAILURES, code) ? FAILURES[code as FailureCode] : OURS;
}
