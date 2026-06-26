import { useEffect, useState, type JSX } from 'react';
import { ArrowLeft, Bot, Check, FileText, Save, Users, X } from 'lucide-react';
import { selectActiveOverlay, useUiStore } from '@app/state';
import type { IpcResponse } from '@shared/ipc';
import { Button, IconButton, StatusChip } from '@shared/ui';
import { StoryDraftAssistantDrawer } from './StoryDraftAssistantDrawer';
import { StoryDraftBeliefExtractionDialog } from './StoryDraftBeliefExtractionDialog';
import styles from './StoryDraftScreen.module.css';
import {
  applyDraftProposal,
  createDraftChangeProposal,
  hasPendingDraftHunks,
  updateAllDraftHunksStatus,
  updateDraftHunkStatus,
  type DraftChangeProposal,
  type DraftDiffHunkStatus,
} from './story-draft-diff';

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
  const [draftProposal, setDraftProposal] = useState<DraftChangeProposal | null>(null);
  const [loadStatus, setLoadStatus] = useState<LoadStatus>('loading');
  const [project, setProject] = useState<StoryProject | null>(null);
  const [saveStatus, setSaveStatus] = useState<SaveStatus>('idle');
  const [beliefDialogOpen, setBeliefDialogOpen] = useState(false);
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
        setDraftProposal(null);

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

  function handleDraftProposal({
    revisedMarkdown,
    summary,
  }: {
    readonly revisedMarkdown: string;
    readonly summary: string;
  }): void {
    const nextProposal = createDraftChangeProposal({
      baseMarkdown: draftMarkdown,
      revisedMarkdown,
      summary,
    });

    if (nextProposal.hunks.length === 0) {
      return;
    }

    setDraftProposal(nextProposal);
  }

  function handleHunkStatus(hunkId: string, status: DraftDiffHunkStatus): void {
    setDraftProposal((currentProposal) => {
      if (currentProposal === null) {
        return null;
      }

      const nextProposal = updateDraftHunkStatus(currentProposal, hunkId, status);
      setDraftMarkdown(applyDraftProposal(nextProposal));
      setSaveStatus('idle');

      return hasPendingDraftHunks(nextProposal) ? nextProposal : null;
    });
  }

  function handleAllHunksStatus(status: DraftDiffHunkStatus): void {
    setDraftProposal((currentProposal) => {
      if (currentProposal === null) {
        return null;
      }

      const nextProposal = updateAllDraftHunksStatus(currentProposal, status);
      setDraftMarkdown(applyDraftProposal(nextProposal));
      setSaveStatus('idle');

      return null;
    });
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
            disabled={loadStatus !== 'loaded'}
            label="Извлечь убеждения из черновика"
            onClick={() => setBeliefDialogOpen(true)}
          >
            <Users size={17} aria-hidden="true" />
          </IconButton>
          <IconButton
            aria-expanded={assistantOpen}
            disabled={loadStatus === 'template-required' || loadStatus === 'error'}
            label="AI ассистент"
            onClick={handleAssistantToggle}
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
      {assistantOpen && loadStatus === 'loaded' && project !== null ? (
        <StoryDraftAssistantDrawer
          draftMarkdown={draftMarkdown}
          onClose={closeOverlay}
          onDraftProposal={handleDraftProposal}
          project={project}
          projectId={projectId}
        />
      ) : null}
      {beliefDialogOpen && loadStatus === 'loaded' && project !== null ? (
        <StoryDraftBeliefExtractionDialog
          draftMarkdown={draftMarkdown}
          onClose={() => setBeliefDialogOpen(false)}
          projectId={projectId}
          projectTitle={project.title}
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
        {draftProposal !== null ? (
          <DraftDiffPreview
            onAllHunksStatus={handleAllHunksStatus}
            onHunkStatus={handleHunkStatus}
            proposal={draftProposal}
          />
        ) : (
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
        )}
      </main>
    );
  }
}

function DraftDiffPreview({
  onAllHunksStatus,
  onHunkStatus,
  proposal,
}: {
  readonly onAllHunksStatus: (status: DraftDiffHunkStatus) => void;
  readonly onHunkStatus: (hunkId: string, status: DraftDiffHunkStatus) => void;
  readonly proposal: DraftChangeProposal;
}): JSX.Element {
  return (
    <section
      aria-label="Предложенные правки черновика"
      className={styles.diffPreview}
      role="region"
    >
      <header className={styles.diffHeader}>
        <div>
          <strong>{proposal.summary}</strong>
          <span>{proposal.hunks.length} правок ожидают решения</span>
        </div>
        <div className={styles.diffActions}>
          <Button onClick={() => onAllHunksStatus('rejected')} variant="ghost">
            <X size={16} aria-hidden="true" />
            Отклонить все
          </Button>
          <Button onClick={() => onAllHunksStatus('accepted')} variant="primary">
            <Check size={16} aria-hidden="true" />
            Принять все
          </Button>
        </div>
      </header>
      <div className={styles.diffHunks}>
        {proposal.hunks.map((hunk) => (
          <article className={styles.diffHunk} key={hunk.id}>
            <header className={styles.hunkHeader}>
              <span>
                Строки {hunk.oldStart + 1}-{hunk.oldStart + Math.max(hunk.oldLines.length, 1)}
              </span>
              <div className={styles.hunkActions}>
                <Button onClick={() => onHunkStatus(hunk.id, 'rejected')} variant="ghost">
                  <X size={15} aria-hidden="true" />
                  Отклонить правку
                </Button>
                <Button onClick={() => onHunkStatus(hunk.id, 'accepted')} variant="primary">
                  <Check size={15} aria-hidden="true" />
                  Принять правку
                </Button>
              </div>
            </header>
            <pre className={styles.diffCode}>
              {hunk.oldLines.map((line, index) => (
                <span className={styles.diffRemoved} key={`old-${index}`}>
                  {`- ${line}`}
                </span>
              ))}
              {hunk.newLines.map((line, index) => (
                <span className={styles.diffAdded} key={`new-${index}`}>
                  {`+ ${line}`}
                </span>
              ))}
            </pre>
          </article>
        ))}
      </div>
    </section>
  );
}
