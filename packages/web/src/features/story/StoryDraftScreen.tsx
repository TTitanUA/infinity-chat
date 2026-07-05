import { useCallback, useEffect, useRef, useState, type JSX } from 'react';
import { ArrowLeft, Bot, FileText, Save } from 'lucide-react';
import type { IpcResponse } from '@shared/ipc';
import { Button, IconButton, StatusChip } from '@shared/ui';
import { selectCopilotAppliedSeq, useCopilotPanelController } from './copilot/copilot-panel-controller';
import styles from './StoryDraftScreen.module.css';

type StoryProject = NonNullable<IpcResponse<'projects:get'>>;
type LoadStatus = 'loading' | 'loaded' | 'template-required' | 'error';
type SaveStatus = 'idle' | 'saving' | 'saved' | 'error';

type StoryDraftScreenProps = {
  readonly onBackToProject: () => Promise<void> | void;
  readonly projectId: string;
};

export function StoryDraftScreen({
  onBackToProject,
  projectId,
}: StoryDraftScreenProps): JSX.Element {
  const openCopilotPanel = useCopilotPanelController((state) => state.open);
  // Ручное «Принять» draft.patch в панели соавтора: стрим-событий у ручного apply нет — экран
  // узнаёт о применении через счётчик применённых предложений (тот же канал, что у вики и
  // библиотеки) и перечитывает черновик ниже.
  const appliedDraftPatchSeq = useCopilotPanelController(selectCopilotAppliedSeq('draft.patch'));
  const [draftMarkdown, setDraftMarkdown] = useState('');
  const [loadStatus, setLoadStatus] = useState<LoadStatus>('loading');
  const [project, setProject] = useState<StoryProject | null>(null);
  const [saveStatus, setSaveStatus] = useState<SaveStatus>('idle');
  // Последнее значение черновика, пришедшее с сервера (загрузка/сохранение/авто-apply) — по нему
  // отличаем «автор редактировал поле» от «поле не тронуто и его можно обновить с сервера».
  const lastLoadedDraftRef = useRef('');
  // Актуальное значение поля для асинхронных колбэков подписки (паттерн messagesRef из
  // CopilotPanel): решение «заменять ли» принимается ВНЕ state-апдейтера — StrictMode вызывает
  // апдейтеры дважды, и побочный эффект внутри (мутация ref) ломал бы сравнение (живой баг Ф8).
  const draftMarkdownRef = useRef('');

  useEffect(() => {
    draftMarkdownRef.current = draftMarkdown;
  }, [draftMarkdown]);

  useEffect(() => {
    let cancelled = false;

    async function loadDraftScreen(): Promise<void> {
      setLoadStatus('loading');

      try {
        const loadedProject = await window.infinity.projects.get({ id: projectId });

        if (cancelled) {
          return;
        }

        if (!loadedProject || loadedProject.type !== 'interactive-story') {
          setLoadStatus('error');
          return;
        }

        const storySetup = loadedProject.storySetup ?? {
          draftMarkdown: '',
          setupPhase: 'template-pending',
          templateId: null,
        };

        setProject(loadedProject);
        setDraftMarkdown(storySetup.draftMarkdown);
        lastLoadedDraftRef.current = storySetup.draftMarkdown;

        if (storySetup.templateId === null) {
          setLoadStatus('template-required');
          return;
        }

        setLoadStatus('loaded');
      } catch {
        if (!cancelled) {
          setLoadStatus('error');
        }
      }
    }

    void loadDraftScreen();

    return () => {
      cancelled = true;
    };
  }, [projectId]);

  // Общий перечит черновика с сервера для обоих путей применения draft.patch (trust-стрим и
  // ручное «Принять»). Локальные несохранённые правки автора не затираем: заменяем поле только
  // если оно совпадает с последним загруженным/сохранённым значением.
  const reloadDraftPreservingEdits = useCallback((): void => {
    void window.infinity.projects.get({ id: projectId }).then((loadedProject) => {
      if (!loadedProject || loadedProject.type !== 'interactive-story') {
        return;
      }

      const serverDraft = loadedProject.storySetup?.draftMarkdown ?? '';
      const current = draftMarkdownRef.current;
      const untouched = current === lastLoadedDraftRef.current || current.trim().length === 0;

      setProject(loadedProject);

      if (untouched) {
        lastLoadedDraftRef.current = serverDraft;
        setDraftMarkdown(serverDraft);
      }
    });
  }, [projectId]);

  // Ф8: draft.patch в доверенном режиме применяется СЕРВЕРОМ прямо в ходе соавтора — экран узнаёт
  // об этом только из completed-события стрима. Перечитываем черновик, когда ход принёс
  // предложения; без этого симпл-путь показывает пустой редактор при уже применённом черновике
  // (пойман live-гейтом Ф8).
  useEffect(() => {
    const unsubscribe = window.infinity.copilot.onStreamEvent((event) => {
      if (event.type !== 'completed' || event.projectId !== projectId) {
        return;
      }

      if (event.proposalIds.length === 0) {
        return;
      }

      reloadDraftPreservingEdits();
    });

    return unsubscribe;
  }, [projectId, reloadDraftPreservingEdits]);

  // Ручное «Принять» карточки draft.patch (пойман UI-смоуком «Ярмарка в Полых Холмах»): apply
  // проходит без стрим-событий, и без этой подписки редактор показывал пустой черновик до F5.
  useEffect(() => {
    if (appliedDraftPatchSeq === 0) {
      return;
    }

    reloadDraftPreservingEdits();
  }, [appliedDraftPatchSeq, reloadDraftPreservingEdits]);

  async function handleSaveDraft(): Promise<void> {
    setSaveStatus('saving');

    try {
      const updatedProject = await window.infinity.projects.updateStoryDraft({
        projectId,
        draftMarkdown,
      });

      setProject(updatedProject);
      setDraftMarkdown(updatedProject.storySetup?.draftMarkdown ?? draftMarkdown);
      lastLoadedDraftRef.current = updatedProject.storySetup?.draftMarkdown ?? draftMarkdown;
      setSaveStatus('saved');
    } catch {
      setSaveStatus('error');
    }
  }

  function handleOpenCopilot(): void {
    openCopilotPanel({ prompt: 'Помоги с черновиком: ' });
  }

  function handleBack(): void {
    void onBackToProject();
  }

  return (
    <section className={styles.screen} aria-labelledby="story-draft-title">
      <header className={styles.header}>
        <div className={styles.titleBlock}>
          <span className={styles.kicker}>
            <FileText size={16} aria-hidden="true" />
            Story draft
          </span>
          <h1 id="story-draft-title">Черновик истории</h1>
          {project ? <p>{project.title}</p> : null}
        </div>
        <div className={styles.actions}>
          <IconButton label="Назад к пульту" onClick={handleBack}>
            <ArrowLeft size={17} aria-hidden="true" />
          </IconButton>
          <IconButton
            disabled={loadStatus === 'template-required' || loadStatus === 'error'}
            label="Соавтор"
            onClick={handleOpenCopilot}
          >
            <Bot size={17} aria-hidden="true" />
          </IconButton>
          {saveStatus === 'saved' ? (
            <StatusChip
              className={styles.actionStatus}
              dotLabel="Сохранено"
              role="status"
              tone="success"
            >
              Сохранено
            </StatusChip>
          ) : null}
          {saveStatus === 'error' ? (
            <StatusChip
              className={styles.actionStatus}
              dotLabel="Не сохранено"
              role="alert"
              tone="warning"
            >
              Не сохранено
            </StatusChip>
          ) : null}
          <Button
            disabled={loadStatus !== 'loaded' || saveStatus === 'saving'}
            onClick={() => void handleSaveDraft()}
            variant="primary"
          >
            <Save size={16} aria-hidden="true" />
            Сохранить черновик
          </Button>
        </div>
      </header>

      {renderStatus()}
    </section>
  );

  function renderStatus(): JSX.Element {
    if (loadStatus === 'loading') {
      return <p className={styles.message}>Загружаем черновик...</p>;
    }

    if (loadStatus === 'error') {
      return <p className={styles.message}>Не удалось открыть черновик истории.</p>;
    }

    if (loadStatus === 'template-required') {
      return <p className={styles.message}>Сначала выберите шаблон истории.</p>;
    }

    return (
      <main className={styles.editorPanel} aria-label="Markdown черновика">
        <textarea
          aria-label="Markdown черновика"
          className={styles.editor}
          onChange={(event) => {
            setDraftMarkdown(event.target.value);
            if (saveStatus !== 'saving') {
              setSaveStatus('idle');
            }
          }}
          spellCheck={true}
          value={draftMarkdown}
        />
      </main>
    );
  }
}
