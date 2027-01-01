import { readFileSync } from 'node:fs';
import path from 'node:path';

import ts from 'typescript';
import { describe, expect, test } from 'vitest';

import { createDescriber, describeOperation } from '@module/diagram/describe';
import type { Surroundings } from '@module/engine/run';
import { activeNodes, advance, startRun } from '@module/engine/run';
import type { MachineDefinition } from '@module/model/definition';
import { dnd5e2024 } from '@module/model/definitions/vocabulary-5e';
import { readOperand } from '@module/model/evaluate';
import type { FormulaEntry } from '@module/model/formulas';
import { registerFormulas } from '@module/model/formulas';
import type { Rule } from '@module/model/rules';
import { ask, registerRules } from '@module/model/rules';
import type { Observation } from '@module/model/runtime';
import { validateDefinitions } from '@module/model/validate';
import type { Vocabulary } from '@module/model/vocabulary';
import { registerVocabulary } from '@module/model/vocabulary';
import { english } from '../mocks/dnd5e';

/** The module's package. */
const ROOT = path.resolve(import.meta.dirname, '../../..');
const read = (file: string): string => readFileSync(path.join(ROOT, file), 'utf8');
const PAGE = read('../../docs/developers/schemas.md');

/** The files whose types the page describes, with those it leaves out on purpose. */
const FILES: Record<string, string[]> = {
  'src/module/model/definition.ts': ['Ruleset', 'Role', 'RollKind', 'Opaque'],
  'src/module/model/vocabulary.ts': [],
  'src/module/model/formulas.ts': [],
  // `Abilities` and `Answer` are only passed around.
  'src/module/model/rules.ts': ['Abilities', 'Answer'],
  // What the sets come to is only passed around.
  'src/module/model/rule-sets.ts': ['RuleChange', 'ChangedAmount', 'ChangedUse', 'ChangedHealing'],
  'src/module/model/runtime.ts': ['Certainty', 'PendingWait'],
};
/** Files of which it describes only some types. */
const SOME: Record<string, string[]> = {
  'src/module/model/multiattack.ts': ['MultiattackPlan', 'Routine', 'Pool', 'Replacement', 'MultiattackItem'],
  'src/module/live/record.ts': ['CombatRecord', 'Turn', 'RecordedUse', 'RecordedSpending', 'RecordedRun'],
  'src/module/dnd5e/hold-casting.ts': ['Casting'],
  'src/module/outside/rules.ts': ['OutsideRules', 'GeneralException', 'OutsideSpending', 'OutsideTraits'],
};

/** Names, each with what else belongs to it. Only the forms of a union have that. */
type Rows = Record<string, string[]>;

const nameOf = (member: ts.TypeElement): string => `${member.name?.getText() ?? ''}${member.questionToken ? '?' : ''}`;

/**
 * List what a type consists of.
 * @param declaration - The type
 * @param types - The types of the same file, by name
 * @returns The names of an interface's properties, or the forms of a union
 */
function rowsOfType(
  declaration: ts.InterfaceDeclaration | ts.TypeAliasDeclaration,
  types: ReadonlyMap<string, ts.InterfaceDeclaration | ts.TypeAliasDeclaration>,
): Rows {
  if (ts.isInterfaceDeclaration(declaration)) {
    return Object.fromEntries(declaration.members.map(member => [nameOf(member), []]));
  }
  const membersOf = (type: ts.TypeNode): ts.TypeElement[] => {
    if (ts.isParenthesizedTypeNode(type)) return membersOf(type.type);
    if (ts.isIntersectionTypeNode(type)) return type.types.flatMap(membersOf);
    if (ts.isTypeLiteralNode(type)) return [...type.members];
    const named = types.get(type.getText());
    return named && ts.isInterfaceDeclaration(named) ? [...named.members] : [];
  };
  const forms = ts.isUnionTypeNode(declaration.type) ? declaration.type.types : [declaration.type];
  return Object.fromEntries(
    forms.flatMap(form => {
      const [first, ...others] = membersOf(form);
      if (!first || !ts.isPropertySignature(first)) return [];
      const rest = others.map(nameOf);
      const tag = ['do', 'op', 'kind'].includes(nameOf(first)) ? first.type?.getText() : undefined;
      const names = tag === undefined ? [nameOf(first)] : [...tag.matchAll(/'(\w+)'/g)].map(([, name = '']) => name);
      return names.map(name => [name, rest]);
    }),
  );
}

/**
 * Read the first table below a heading.
 * @param heading - The heading
 * @returns The names in its first column, with those in the second if it is headed "With"
 */
function rowsOfPage(heading: string): Rows {
  const [, below = ''] = PAGE.split(`\n### \`${heading}\`\n`);
  const [table = ''] = /(?:^\|.*\n)+/m.exec(below.split(/^#/m)[0] ?? '') ?? [];
  const [head = [], , ...rows] = table
    .trim()
    .split('\n')
    .map(line => line.split('|').map(cell => cell.trim()));
  const codes = (cell = ''): string[] => [...cell.matchAll(/`([^`]+)`/g)].map(([, code = '']) => code);
  return Object.fromEntries(
    rows.map(([, name, more]) => [codes(name)[0] ?? name ?? '', head[2] === 'With' ? codes(more) : []]),
  );
}

/**
 * Find the exported types of a file.
 * @param file - Its path
 * @returns The types, by name
 */
function typesOf(file: string): Map<string, ts.InterfaceDeclaration | ts.TypeAliasDeclaration> {
  const { statements } = ts.createSourceFile(file, read(file), ts.ScriptTarget.Latest, true);
  return new Map(
    statements
      .filter(statement => ts.isInterfaceDeclaration(statement) || ts.isTypeAliasDeclaration(statement))
      .filter(({ modifiers }) => modifiers?.some(({ kind }) => kind === ts.SyntaxKind.ExportKeyword))
      .map(statement => [statement.name.text, statement]),
  );
}

describe('the page about the schemas', () => {
  const described = [
    ...Object.entries(FILES).flatMap(([file, except]) =>
      [...typesOf(file).keys()].filter(name => !except.includes(name)).map(name => [name, file] as const),
    ),
    ...Object.entries(SOME).flatMap(([file, names]) => names.map(name => [name, file] as const)),
  ];

  test.each(described)('describes %s as it is in %s', (name, file) => {
    const types = typesOf(file);
    const declaration = types.get(name) ?? expect.fail(`${file} has no ${name}`);
    const rows = rowsOfType(declaration, types);
    expect(Object.keys(rows)).not.toEqual([]);
    expect(rowsOfPage(name)).toEqual(rows);
  });

  test('lists the questions of 5e, and what is stored', () => {
    const missing = (ids: readonly string[]): string[] => ids.filter(id => !PAGE.includes(`\`${id}\``));
    expect(missing(dnd5e2024.questions.map(({ id }) => id))).toEqual([]);
    const globals = read('src/types/global.d.ts');
    const within = (name: string): string => globals.split(`interface ${name} {`)[1]?.split('\n  }\n')[0] ?? '';
    const settings = [...within('SettingConfig').matchAll(/'mondarth-visualizer\.(\w+)'/g)].map(([, id = '']) => id);
    const flags = [...within('FlagConfig').matchAll(/'mondarth-visualizer': \{([^}]*)\}/g)].flatMap(([, inner = '']) =>
      [...inner.matchAll(/(\w+)\?:/g)].map(([, id = '']) => id),
    );
    expect(settings.length).toBeGreaterThan(5);
    expect(flags).toContain('record');
    expect(missing([...settings, ...flags])).toEqual([]);
  });
});

test('its small game can be played', () => {
  const examples = [...PAGE.matchAll(/```json\n([\s\S]*?)```/g)].map(([, json = '']): unknown => JSON.parse(json));
  const [vocabulary, formulas, rules, turn] = examples as [Vocabulary, FormulaEntry[], Rule[], MachineDefinition];
  registerVocabulary(vocabulary);
  registerFormulas(vocabulary.id, formulas);
  registerRules(vocabulary.id, rules);
  expect(validateDefinitions([turn])).toEqual([]);

  const context = { ruleset: vocabulary.id, event: { force: 11 } };
  expect(readOperand({ calculated: 'wound' }, context)).toBe(5);
  const cost = (features: string[]): unknown =>
    ask(vocabulary.id, 'strike.cost', { about: 'strike', abilities: { features: new Set(features) }, context }).value;
  expect([cost([]), cost(['heavy-blow'])]).toEqual([1, 2]);

  const surroundings: Surroundings = { definitions: [turn] };
  const happens = (event: string): Observation => ({
    event,
    subject: 'Actor.duellist',
    targets: [],
    certainty: 'recorded',
    provenance: { origin: 'user', ref: 'test' },
    data: { force: 11 },
  });
  const play = (...events: string[]): string[] => {
    const begun = startRun(turn.id, { self: ['Actor.duellist'], target: [] }, surroundings);
    const [instance] = events.reduce((run, event) => advance(run, happens(event), surroundings), begun).instances;
    return instance ? [...activeNodes(instance).keys()] : [];
  };
  expect(play('turn.start', 'strike')).toEqual(['acting']);
  expect(play('turn.start', 'strike', 'strike')).toEqual(['done']);
  expect(play('turn.start', 'strike', 'strike', 'turn.end')).toEqual(['waiting']);

  const wound = turn.transitions.find(({ id }) => id === 'strike')?.operations?.[1];
  expect(wound && describeOperation(wound, createDescriber([turn], english))).toContain(
    '(half of the force, rounded down, at least 1)',
  );
});
