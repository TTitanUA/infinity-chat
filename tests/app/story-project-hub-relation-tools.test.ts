import { describe, expect, it } from 'vitest';
import {
  createRelationToolRunnerSystemPrompt,
  createStoryHubToolRunContent,
  formatRelationToolAllowedScope,
  getRelationScoutPassSendMessage,
  getRelationToolConfig,
  getRelationToolMissingEntitiesMessage,
  getRelationToolScoutPasses,
  isEntityInRelationToolFocus,
  relationTools,
} from '@features/story/story-project-hub-relation-tools';
import type { StoryCodexEntity } from '@features/story/story-project-hub-map-model';

const storyEntity = (overrides: Partial<StoryCodexEntity> = {}): StoryCodexEntity => ({
  attributes: {},
  createdAt: '2026-05-18T07:50:00.000Z',
  id: 'character-nika',
  kindId: 'character',
  label: 'Ника',
  projectId: 'project-1',
  refSlug: 'CH_NIKA_1',
  status: 'active',
  summary: '',
  updatedAt: '2026-05-18T07:50:00.000Z',
  visibility: 'assistant-visible',
  ...overrides,
});

describe('story-project-hub-relation-tools', () => {
  it('keeps relation tools split by actor scope and scout passes', () => {
    expect(relationTools.map((tool) => tool.id)).toEqual([
      'characters',
      'groups',
      'entity-locations',
      'location-topology',
      'canon',
    ]);

    expect(getRelationToolConfig('groups')).toMatchObject({
      buttonLabel: 'Создать связи групп',
      focusKindIds: ['faction'],
      passIds: ['group_membership_audit', 'group_to_group_audit'],
    });
    expect(getRelationToolConfig('location-topology')).toMatchObject({
      focusKindIds: ['location'],
      passIds: ['location_topology'],
    });
    expect(getRelationToolConfig('missing' as never).id).toBe('characters');
  });

  it('derives scout passes, social overrides and allowed scope text', () => {
    const characterTool = getRelationToolConfig('characters');
    const groupTool = getRelationToolConfig('groups');
    const characterScoutPasses = getRelationToolScoutPasses(characterTool);
    const socialPass = characterScoutPasses.find((pass) => pass.id === 'social_relations');

    expect(characterScoutPasses.map((pass) => pass.id)).toEqual([
      'social_relations',
      'family_kinship_audit',
      'character_pair_audit',
    ]);
    expect(socialPass).toBeDefined();
    expect(getRelationScoutPassSendMessage(socialPass!, characterTool)).toContain(
      'только связи персонаж-персонаж',
    );
    expect(getRelationScoutPassSendMessage(socialPass!, groupTool)).toContain(
      'связи персонажей с группами',
    );
    expect(formatRelationToolAllowedScope(getRelationToolConfig('entity-locations'))).toBe(
      'только персонаж/группа ↔ локация',
    );
  });

  it('validates entity preconditions and focus by relation tool', () => {
    const character = storyEntity();
    const group = storyEntity({
      id: 'group-family',
      kindId: 'faction',
      label: 'Семья',
      refSlug: 'GR_FAMILY_1',
    });
    const location = storyEntity({
      id: 'location-house',
      kindId: 'location',
      label: 'Дом',
      refSlug: 'LOC_HOUSE_1',
    });
    const canon = storyEntity({
      id: 'canon-rule',
      kindId: 'rule',
      label: 'Правило',
      refSlug: 'CAN_RULE_1',
    });

    expect(
      getRelationToolMissingEntitiesMessage([character], getRelationToolConfig('characters')),
    ).toBe('Для связей персонажей нужно хотя бы два персонажа.');
    expect(
      getRelationToolMissingEntitiesMessage(
        [character, group, location],
        getRelationToolConfig('entity-locations'),
      ),
    ).toBeNull();
    expect(
      getRelationToolMissingEntitiesMessage([canon, character], getRelationToolConfig('canon')),
    ).toBeNull();
    expect(isEntityInRelationToolFocus(location, getRelationToolConfig('characters'))).toBe(false);
    expect(isEntityInRelationToolFocus(location, getRelationToolConfig('location-topology'))).toBe(
      true,
    );
  });

  it('builds stateless runner prompts and truncates large tool-run content', () => {
    const runnerPrompt = createRelationToolRunnerSystemPrompt(getRelationToolConfig('canon'));
    const prompt = `Черновик\n${'x'.repeat(36000)}\nTAIL_MARKER`;
    const content = createStoryHubToolRunContent({
      instruction: 'Проверь канон',
      prompt,
    });

    expect(runnerPrompt).toContain('Режим тула связей: canon');
    expect(runnerPrompt).toContain('Не используй историю чата');
    expect(content.length).toBeLessThanOrEqual(30000);
    expect(content).toContain('[...prompt shortened to fit relation tool-run limit...]');
    expect(content).toContain('Задача запуска: Проверь канон');
    expect(content).toContain('TAIL_MARKER');
  });
});
