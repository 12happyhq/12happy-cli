/* The agent skill and the two manifests that install it: valid, pointing at the same folder, and within the skill's own rules. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const NAME = 'site-check';
const skill = read(`skills/${NAME}/SKILL.md`);
const [, front, body] = skill.match(/^---\n([\s\S]+?)\n---\n([\s\S]+)$/);
const field = (name) => front.match(new RegExp(`^${name}: (.+)$`, 'm'))?.[1];

test('SKILL.md follows the Agent Skills format', () => {
  assert.equal(field('name'), NAME);
  assert.ok(field('description').length <= 1024);
  assert.ok(field('compatibility').length <= 500);
  assert.ok(body.split('\n').length < 500);
});

test('the skill links to 12hpy.com once, tagged, and says "locations"', () => {
  assert.deepEqual(skill.match(/https?:\/\/[\w.]*12hpy\.com\S*/g), ['https://www.12hpy.com/pricing?utm_source=skill']);
  assert.doesNotMatch(skill, /\bregions?\b|\binstant|guarantee/i);
});

test('the command in the skill is one the CLI accepts', async () => {
  const { parseArgs } = await import('../src/cli.js');
  const [, args] = body.match(/^npx -y 12happy@latest (.+)$/m);
  const opts = parseArgs(args.split(' '));
  assert.equal(opts.command, 'check');
  assert.equal(opts.offer, false);
});

test('both manifests install the same skill folder', () => {
  const gemini = JSON.parse(read('gemini-extension.json')); // loads skills/ at the root by itself
  const [plugin] = JSON.parse(read('.claude-plugin/marketplace.json')).plugins;
  assert.equal(gemini.name, '12happy');
  assert.equal(gemini.version, JSON.parse(read('package.json')).version); // Gemini CLI installs the GitHub release, so they move together
  assert.equal(plugin.name, '12happy');
  assert.equal(plugin.source, `./skills/${NAME}`);
});
