import { beforeEach, describe, expect, it } from 'vitest';
import {
  selectCopilotAppliedSeq,
  selectCopilotStagedLibraryTemplateDraft,
  selectCopilotStoryDataAppliedSeq,
  useCopilotPanelController,
} from '@features/story/copilot/copilot-panel-controller';

describe('copilot panel controller', () => {
  beforeEach(() => {
    useCopilotPanelController.setState({
      isOpen: false,
      prefill: null,
      appliedSeqByKind: {},
      stagedLibraryTemplateDraft: null,
    });
  });

  it('open() без аргументов открывает панель без префилла', () => {
    useCopilotPanelController.getState().open();

    const state = useCopilotPanelController.getState();
    expect(state.isOpen).toBe(true);
    expect(state.prefill).toBeNull();
  });

  it('open(prefill) открывает панель и сохраняет scope/threadTitle/prompt точки входа', () => {
    useCopilotPanelController.getState().open({
      scope: { surface: 'entity', entityId: 'char-1', entityKindId: 'character' },
      threadTitle: 'Обсудить: Тобиас',
      prompt: 'Обсудим персонажа «Тобиас».',
    });

    const state = useCopilotPanelController.getState();
    expect(state.isOpen).toBe(true);
    expect(state.prefill).toEqual({
      scope: { surface: 'entity', entityId: 'char-1', entityKindId: 'character' },
      threadTitle: 'Обсудить: Тобиас',
      prompt: 'Обсудим персонажа «Тобиас».',
    });
  });

  it('consumePrefill() сбрасывает prefill, не закрывая панель', () => {
    useCopilotPanelController.getState().open({ prompt: 'Помоги с пунктом чек-листа: X.' });
    useCopilotPanelController.getState().consumePrefill();

    const state = useCopilotPanelController.getState();
    expect(state.isOpen).toBe(true);
    expect(state.prefill).toBeNull();
  });

  it('close() закрывает панель', () => {
    useCopilotPanelController.getState().open();
    useCopilotPanelController.getState().close();

    expect(useCopilotPanelController.getState().isOpen).toBe(false);
  });

  // Фикс «нажал Принять и ничего»: экран за панелью узнаёт о применённом предложении через
  // монотонный счётчик по виду — и перезагружает свои данные.
  it('notifyProposalApplied() инкрементит счётчик своего вида, не трогая чужие', () => {
    const { notifyProposalApplied } = useCopilotPanelController.getState();

    notifyProposalApplied('attribute-template.create');
    notifyProposalApplied('attribute-template.create');
    notifyProposalApplied('entity.patch');

    const state = useCopilotPanelController.getState();
    expect(selectCopilotAppliedSeq('attribute-template.create')(state)).toBe(2);
    expect(selectCopilotAppliedSeq('entity.patch')(state)).toBe(1);
    expect(selectCopilotAppliedSeq('scene.patch')(state)).toBe(0);
  });

  // Плитки пульта и чек-лист «Что дальше» подписаны на суммарный счётчик видов, меняющих данные
  // дашборда (сущности/сцены/черновик/параметры/поля/убеждения) — «Принять» любого освежает без F5.
  it('selectCopilotStoryDataAppliedSeq суммирует все виды, меняющие данные дашборда', () => {
    const { notifyProposalApplied } = useCopilotPanelController.getState();

    expect(selectCopilotStoryDataAppliedSeq(useCopilotPanelController.getState())).toBe(0);

    notifyProposalApplied('entity.create');
    notifyProposalApplied('scene.propose');
    notifyProposalApplied('draft.patch');
    notifyProposalApplied('parameters.patch');
    notifyProposalApplied('profile-field.create');
    notifyProposalApplied('belief.author');
    notifyProposalApplied('entity.patch');
    notifyProposalApplied('scene.patch');

    expect(selectCopilotStoryDataAppliedSeq(useCopilotPanelController.getState())).toBe(8);
  });

  it('selectCopilotStoryDataAppliedSeq игнорирует виды вне данных дашборда (напр. attribute-template.create)', () => {
    const { notifyProposalApplied } = useCopilotPanelController.getState();

    notifyProposalApplied('attribute-template.create');
    notifyProposalApplied('attribute-template.create');

    expect(selectCopilotStoryDataAppliedSeq(useCopilotPanelController.getState())).toBe(0);
  });

  // Направление «Принять заполняет форму»: apply attribute-template.create больше не пишет в БД —
  // панель кладёт черновик сюда, экран библиотеки его забирает и сбрасывает.
  it('stageLibraryTemplateDraft() кладёт черновик, селектор его отдаёт, consumeStagedLibraryTemplateDraft() сбрасывает', () => {
    const draft = {
      kindId: 'character' as const,
      key: 'combat_style',
      label: 'Боевой стиль',
      description: '',
      fieldType: 'select' as const,
      valueFormat: 'enum_one' as const,
      genderScope: 'all' as const,
      defaultVisibility: 'private' as const,
      includeInContext: true,
      isRequired: false,
      isNsfw: false,
      promptHint: '',
      settings: { options: ['Фехтование', 'Магия'] },
    };

    useCopilotPanelController.getState().stageLibraryTemplateDraft(draft);

    expect(selectCopilotStagedLibraryTemplateDraft(useCopilotPanelController.getState())).toEqual(
      draft,
    );

    useCopilotPanelController.getState().consumeStagedLibraryTemplateDraft();

    expect(
      selectCopilotStagedLibraryTemplateDraft(useCopilotPanelController.getState()),
    ).toBeNull();
  });
});
