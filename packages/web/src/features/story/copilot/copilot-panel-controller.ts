import { create } from 'zustand';
import type {
  CopilotAttributeTemplatePayload,
  CopilotScenePatchPayload,
  CopilotThreadScope,
} from '@shared/story-copilot';

/**
 * Мини-стор точек входа панели соавтора (Ф6): кнопки на любых story-экранах (вики персонажа,
 * чек-лист готовности) не имеют пропа до `CopilotPanelHost` — панель смонтирована в `AppShell`,
 * а не в дереве текущего экрана — поэтому просят открыться и положить префилл через этот модульный
 * синглтон вместо прокидывания колбэков через роутер. Технология — zustand: в проекте это уже
 * принятый паттерн для похожего кросс-дерева состояния (`@app/state/ui-store`), но копилот держит
 * СВОЙ стор, а не переиспользует `useUiStore` — тот моделирует один эксклюзивный оверлей
 * (открытие одного закрывает предыдущий), а панель соавтора — постоянный drawer, который может
 * быть открыт параллельно с любым overlay/экраном и не должен захлопываться при их переключении.
 */

// Каноническая форма (см. @shared/story-copilot.ts CopilotThreadScope) — точки входа с других
// экранов (напр. «Обсудить с соавтором» в шапке вики сущности, StoryEntityWikiScreen) кладут её
// сюда как override контекста: панель использует ЭТОТ scope вместо вычисленного из текущего
// роута (см. createThread в CopilotPanel.tsx).
export type CopilotPanelPrefillScope = CopilotThreadScope;

// Черновик шаблона библиотеки атрибутов, уже полностью резолвнутый payload-схемой соавтора
// (copilotAttributeTemplatePayloadSchema — дефолты применены). Направление «Принять заполняет
// форму»: экран библиотеки читает staged-черновик и подставляет его в левую форму вместо того,
// чтобы apply сразу писал шаблон в БД.
export type CopilotLibraryTemplateDraft = CopilotAttributeTemplatePayload['template'];

export type CopilotPanelPrefill = {
  readonly scope?: CopilotPanelPrefillScope;
  readonly threadTitle?: string;
  readonly prompt?: string;
  // Ф8: симпл-старт мастера кладёт prompt и сразу просит его отправить (не просто заполнить
  // композер) — используется вместе с threadTitle, чтобы гарантированно завести отдельный тред,
  // а не подмешаться в уже открытый.
  readonly autoSend?: boolean;
};

type CopilotPanelControllerState = {
  readonly isOpen: boolean;
  readonly prefill: CopilotPanelPrefill | null;
  /**
   * Оповещение «предложение соавтора применено»: панель и экраны не связаны деревом, поэтому
   * после успешного apply экран за панелью (библиотека, вики) не знал об изменении данных и
   * показывал старьё до F5 — пользователь жал «Принять» и видел «ничего». Монотонный счётчик
   * ПО ВИДУ предложения: подписчик кладёт свой seq в deps загрузочного эффекта — каждый apply
   * своего вида перезагружает данные, чужие виды не дёргают.
   */
  readonly appliedSeqByKind: Readonly<Record<string, number>>;
  // Направление «Принять заполняет форму» (attribute-template.create): apply на сервере больше не
  // пишет шаблон в БД — вместо этого панель кладёт сюда предложенный черновик, а экран библиотеки
  // (StoryAttributeLibraryTemplateScreen) забирает его ровно один раз и подставляет в форму.
  readonly stagedLibraryTemplateDraft: CopilotLibraryTemplateDraft | null;
  // id сцены, чья форма подготовки сейчас открыта (регистрирует StorySceneScreen на монтировании,
  // чистит на анмаунте). Панель по нему решает, применять ли scene.patch «в форму без БД» (сцена
  // открыта) или прежним путём через apply в БД (сцена не открыта / батч).
  readonly openSceneId: string | null;
  // То же направление «Принять заполняет форму», но для scene.patch: панель кладёт сюда payload
  // правки, открытая форма сцены (StorySceneScreen) забирает его ровно один раз и вливает в свой
  // локальный черновик; в БД правка уходит только по «Сохранить».
  readonly stagedScenePatch: CopilotScenePatchPayload | null;
  readonly open: (prefill?: CopilotPanelPrefill) => void;
  readonly close: () => void;
  readonly consumePrefill: () => void;
  readonly notifyProposalApplied: (kind: string) => void;
  readonly stageLibraryTemplateDraft: (draft: CopilotLibraryTemplateDraft) => void;
  readonly consumeStagedLibraryTemplateDraft: () => void;
  readonly setOpenSceneId: (sceneId: string | null) => void;
  readonly stageScenePatch: (patch: CopilotScenePatchPayload) => void;
  readonly consumeStagedScenePatch: () => void;
};

export const useCopilotPanelController = create<CopilotPanelControllerState>()((set) => ({
  isOpen: false,
  prefill: null,
  appliedSeqByKind: {},
  stagedLibraryTemplateDraft: null,
  openSceneId: null,
  stagedScenePatch: null,
  open: (prefill) => set({ isOpen: true, prefill: prefill ?? null }),
  close: () => set({ isOpen: false }),
  // Панель забирает префилл ровно один раз (создаёт тред/кладёт текст в композер) и сбрасывает
  // его — иначе повторное открытие/закрытие панели без явной команды кнопки заново подставило бы
  // старый prompt в composer.
  consumePrefill: () => set({ prefill: null }),
  notifyProposalApplied: (kind) =>
    set((state) => ({
      appliedSeqByKind: {
        ...state.appliedSeqByKind,
        [kind]: (state.appliedSeqByKind[kind] ?? 0) + 1,
      },
    })),
  stageLibraryTemplateDraft: (draft) => set({ stagedLibraryTemplateDraft: draft }),
  // Экран забирает черновик ровно один раз (заполняет форму) и сбрасывает его — иначе повторный
  // рендер/ремоунт экрана заново подставил бы уже применённый черновик.
  consumeStagedLibraryTemplateDraft: () => set({ stagedLibraryTemplateDraft: null }),
  setOpenSceneId: (sceneId) => set({ openSceneId: sceneId }),
  stageScenePatch: (patch) => set({ stagedScenePatch: patch }),
  // Форма сцены забирает правку ровно один раз (вливает в черновик) и сбрасывает — как и с
  // библиотечным черновиком выше.
  consumeStagedScenePatch: () => set({ stagedScenePatch: null }),
}));

export function selectCopilotPanelOpen(state: CopilotPanelControllerState): boolean {
  return state.isOpen;
}

export function selectCopilotPanelPrefill(
  state: CopilotPanelControllerState,
): CopilotPanelPrefill | null {
  return state.prefill;
}

/**
 * seq применённых предложений ЭТОГО вида (0 — ещё не применялось): подписчик кладёт значение в
 * deps своего загрузочного эффекта и перезагружает данные после каждого apply своего вида.
 */
export function selectCopilotAppliedSeq(
  kind: string,
): (state: CopilotPanelControllerState) => number {
  return (state) => state.appliedSeqByKind[kind] ?? 0;
}

export function selectCopilotStagedLibraryTemplateDraft(
  state: CopilotPanelControllerState,
): CopilotLibraryTemplateDraft | null {
  return state.stagedLibraryTemplateDraft;
}

export function selectCopilotStagedScenePatch(
  state: CopilotPanelControllerState,
): CopilotScenePatchPayload | null {
  return state.stagedScenePatch;
}

/**
 * Виды предложений, apply которых меняет данные дашборда Story Hub: сущности (плитка «Мир» +
 * резолв чек-листа), сцены-сессии (плитки «Подготовка»/«Игра»), черновик и параметры (плитка
 * «Замысел»), поля профиля и убеждения (влияют на готовность в чек-листе). Сумма seq'ов по всем
 * этим видам монотонна (каждое слагаемое только растёт) — годится как единый deps-триггер: пульт
 * и чек-лист перезагружают свои данные после «Принять» любого из этих видов, без F5.
 */
const STORY_HUB_DATA_APPLIED_KINDS = [
  'entity.create',
  'entity.patch',
  'scene.propose',
  'scene.patch',
  'draft.patch',
  'parameters.patch',
  'profile-field.create',
  'belief.author',
] as const;

export function selectCopilotStoryDataAppliedSeq(state: CopilotPanelControllerState): number {
  return STORY_HUB_DATA_APPLIED_KINDS.reduce(
    (sum, kind) => sum + (state.appliedSeqByKind[kind] ?? 0),
    0,
  );
}
