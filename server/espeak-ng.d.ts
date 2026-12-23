declare module 'espeak-ng' {
  /** Runs the eSpeak program once with these arguments; FS holds the files it wrote. */
  export default function run(options: {
    arguments: string[];
    print?: (line: string) => void;
    printErr?: (line: string) => void;
  }): Promise<{ FS: { readFile(path: string, options: { encoding: 'utf8' }): string } }>;
}
