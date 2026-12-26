// What the analysis is doing, and why it stopped, in plain words.
import type { JobStatus } from '@rea-studio/pipeline/contracts';

type Progress = JobStatus['progress'];

/** The analyzer's own progress lines, said for someone who doesn't know its tools. Unknown ones pass through. */
export function progressWords(progress: Progress): string {
  const said = progress?.message.trim() ?? '';
  if (!said) return 'Getting started…';
  const file = /^Parsing and projecting (.+?) \((\d+)\/(\d+)\)$/u.exec(said);
  if (file) return `Reading ${file[1]} (${Number(file[2]).toLocaleString('en-US')} of ${Number(file[3]).toLocaleString('en-US')} files)…`;
  const calls = /^call graph: (\d+)\/(\d+) functions$/u.exec(said);
  if (calls) return `Working out which function calls which (${Number(calls[1]).toLocaleString('en-US')} of ${Number(calls[2]).toLocaleString('en-US')})…`;
  const classes = /^decompiling methods of (\d+) classes$/u.exec(said);
  if (classes) return `Reading the code of ${Number(classes[1]).toLocaleString('en-US')} classes…`;
  if (/^Reading the program's headers/u.test(said)) return 'Finding out what kind of program it is…';
  if (/^Reading \.NET metadata/u.test(said)) return 'Reading its classes, methods and calls…';
  if (/Ghidra/u.test(said)) return 'Taking the machine code apart. This is the slow part, and it can take many minutes…';
  if (/JADX/u.test(said)) return 'Turning the app back into readable code. This is the slow part…';
  if (/^tracing references/u.test(said)) return 'Following which class uses which…';
  if (/method body is unavailable/u.test(said)) return 'One method couldn’t be read. Marking the gap and carrying on…';
  return /[.…]$/u.test(said) ? said : `${said}…`;
}

export function failureWords(status: Pick<JobStatus, 'error' | 'errorCode'>): { heading: string; text: string; tryLocal: boolean } {
  const said = status.error ?? '';
  if (status.errorCode === 'timeout')
    return { heading: 'This app took too long', text: 'It wasn’t finished within the time one app gets here, which happens with very large programs. On your own computer there’s no time limit.', tryLocal: true };
  if (/larger than this server accepts/u.test(said))
    return { heading: 'This app is too big', text: 'It has too many files, or gets too large once unpacked. On your own computer there’s no such limit.', tryLocal: true };
  if (/more memory/u.test(said))
    return { heading: 'This app needs more memory', text: 'Reading it took more memory than one app gets here. Your own computer may have enough.', tryLocal: true };
  if (/result limit/u.test(said))
    return { heading: 'This map got too big', text: 'The app was read, but its map came out larger than we can send. You can make it on your own computer.', tryLocal: true };
  if (/lost its (?:queue|storage) connection/u.test(said))
    return { heading: 'Something broke on our side', text: 'The analysis lost its connection halfway. It’s nothing to do with your file. Upload it again to retry.', tryLocal: true };
  if (/invalid_input|valid application file/u.test(said))
    return { heading: 'REA couldn’t read this file', text: 'It doesn’t look like a finished program, or it’s damaged. If the app works on your computer, make sure you picked the app’s own file and not its installer.', tryLocal: false };
  return { heading: 'REA couldn’t read this app', text: 'The analysis stopped before it was done. Your file has been deleted from the server. Analyzing it on your own computer shows the full error.', tryLocal: true };
}
