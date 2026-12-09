/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { homedir } from 'node:os';
import { matchProject, type Project } from '../src/tools/coding.js';
import { ToolRegistry, ALL_TOOLS } from '../src/tools/registry.js';
import { testConfig } from '../src/config.js';
import { FakeExec } from './helpers.js';

const H = homedir();
const P = (path: string, mtimeMs = 0): Project => ({ name: path.split('/').pop()!, path: `${H}/${path}`, mtimeMs });
const projects = [
  P('caliiber-website', 1),
  P('caliiber-deployed/caliiber-website', 5),
  P('HireFlow/HiringBackened'),
  P('HireFlow/HiringFrontened'),
  P('out/outreach-tool', 9),
  P('outreach-tool', 1),
];

describe('coding mode', () => {
  it('matches spoken project names, preferring recent and non-copy folders', () => {
    expect(matchProject('caliiber', projects)[0]!.path).toBe(`${H}/caliiber-deployed/caliiber-website`);
    expect(matchProject('the hiring backend', projects)[0]!.path).toBe(`${H}/HireFlow/HiringBackened`);
    expect(matchProject('outreach tool', projects)[0]!.path).toBe(`${H}/outreach-tool`);
    expect(matchProject('banana', projects)).toEqual([]);
  });

  it('opens Claude Code in the project in a terminal, with the task and mode', async () => {
    let script = '';
    let cwd = '';
    const exec = new FakeExec()
      .on('find', () => `${H}/HireFlow/HiringBackened/.git\n`)
      .on('kitty', (args) => {
        const wrapper = args[args.length - 1]!;
        script = readFileSync(join(dirname(wrapper), 'command.sh'), 'utf8');
        cwd = readFileSync(wrapper, 'utf8');
        return '';
      });
    const config = testConfig({ CLAUDE_CODE_PATH: process.execPath }); // any existing file stands in for claude
    const reg = new ToolRegistry(ALL_TOOLS, { config, exec });
    const r = await reg.execute('start_coding_session', { project: 'hiring backend', task: "fix the login bug, it's 500ing", mode: 'careful' }, { exec, config } as any);
    expect(r.ok).toBe(true);
    expect(script).toContain('--permission-mode default');
    expect(script).toContain(`'fix the login bug, it'\\''s 500ing'`);
    expect(cwd).toContain(`cd '${H}/HireFlow/HiringBackened'`);
    expect(r.output.text).toContain('~/HireFlow/HiringBackened');
  });
});
