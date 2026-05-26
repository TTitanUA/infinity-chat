import { useEffect, useState, type JSX } from 'react';
import { ArrowLeft, Bot, FileText, Save } from 'lucide-react';
import { selectActiveOverlay, useUiStore } from '@app/state';
import type { IpcResponse } from '@shared/ipc';
import { Button, IconButton, StatusChip } from '@shared/ui';
import { StoryDraftAssistantDrawer } from './StoryDraftAssistantDrawer';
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
  const activeOverlay = useUiStore(selectActiveOverlay);
  const closeOverlay = useUiStore((state) => state.closeOverlay);
  const openOverlay = useUiStore((state) => state.openOverlay);
  const [draftMarkdown, setDraftMarkdown] = useState('');
  const [loadStatus, setLoadStatus] = useState<LoadStatus>('loading');
  const [project, setProject] = useState<StoryProject | null>(null);
  const [saveStatus, setSaveStatus] = useState<SaveStatus>('idle');
  const assistantOpen = activeOverlay === 'storyDraftAssistant';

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

  useEffect(() => {
    return () => {
      if (useUiStore.getState().activeOverlay === 'storyDraftAssistant') {
        useUiStore.getState().closeOverlay();
      }
    };
  }, []);

  useEffect(() => {
    if ((loadStatus === 'template-required' || loadStatus === 'error') && assistantOpen) {
      closeOverlay();
    }
  }, [assistantOpen, closeOverlay, loadStatus]);

  async function handleSaveDraft(): Promise<void> {
    setSaveStatus('saving');

    try {
      const updatedProject = await window.infinity.projects.updateStoryDraft({
        projectId,
        draftMarkdown,
      });

      setProject(updatedProject);
      setDraftMarkdown(updatedProject.storySetup?.draftMarkdown ?? draftMarkdown);
      setSaveStatus('saved');
    } catch {
      setSaveStatus('error');
    }
  }

  function handleAssistantToggle(): void {
    if (assistantOpen) {
      closeOverlay();
      return;
    }

    openOverlay('storyDraftAssistant');
  }

  function handleBack(): void {
    if (assistantOpen) {
      closeOverlay();
    }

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
            aria-expanded={assistantOpen}
            disabled={loadStatus === 'template-required' || loadStatus === 'error'}
            label="AI ассистент"
            onClick={handleAssistantToggle}
          >
            <Bot size={17} aria-hidden="true" />
          </IconButton>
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
      {assistantOpen && loadStatus === 'loaded' && project !== null ? (
        <StoryDraftAssistantDrawer
          draftMarkdown={draftMarkdown}
          onClose={closeOverlay}
          project={project}
          projectId={projectId}
        />
      ) : null}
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
        {saveStatus === 'saved' ? (
          <StatusChip
            className={styles.editorStatus}
            dotLabel="Черновик сохранен"
            role="status"
            tone="success"
          >
            Черновик сохранен
          </StatusChip>
        ) : null}
        {saveStatus === 'error' ? (
          <StatusChip
            className={styles.editorStatus}
            dotLabel="Не удалось сохранить черновик"
            role="alert"
            tone="warning"
          >
            Не удалось сохранить черновик
          </StatusChip>
        ) : null}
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
