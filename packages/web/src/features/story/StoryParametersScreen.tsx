import { useEffect, useMemo, useState, type JSX } from 'react';
import type { IpcResponse } from '@shared/ipc';
import {
  createDefaultStoryParameters,
  storyParameterPresets,
  type StoryParameters,
} from '@shared/story-settings';
import { useCopilotPanelController } from './copilot/copilot-panel-controller';
import {
  applyPresetToParameters,
  createStoryParametersSummaryRows,
  filterOptionsForProject,
  findMatchingPresetId,
  genreOptions,
  getStoryParametersErrorMessage,
  normalizeParametersForProject,
  paceOptions,
  toneOptions,
} from './story-parameters-screen-model';
import {
  StoryParametersScreenContent,
  StoryParametersScreenHeader,
  StoryParametersScreenMessage,
  type StoryParametersScreenLoadStatus,
  type StoryParametersScreenSaveStatus,
} from './story-parameters-screen-ui';
import styles from './StoryParametersScreen.module.css';

type StoryProject = NonNullable<IpcResponse<'projects:get'>>;

type StoryParametersScreenProps = {
  readonly onBackToProject: () => Promise<void> | void;
  readonly projectId: string;
};

export function StoryParametersScreen({
  onBackToProject,
  projectId,
}: StoryParametersScreenProps): JSX.Element {
  const openCopilotPanel = useCopilotPanelController((state) => state.open);
  const [catalogVisible, setCatalogVisible] = useState(false);
  const [loadStatus, setLoadStatus] = useState<StoryParametersScreenLoadStatus>('loading');
  const [parameters, setParameters] = useState<StoryParameters>(() =>
    createDefaultStoryParameters(),
  );
  const [project, setProject] = useState<StoryProject | null>(null);
  const [saveErrorMessage, setSaveErrorMessage] = useState('');
  const [saveStatus, setSaveStatus] = useState<StoryParametersScreenSaveStatus>('idle');
  const isNsfwProject = project?.nsfw === true;
  const availableGenreOptions = useMemo(
    () => filterOptionsForProject(genreOptions, isNsfwProject),
    [isNsfwProject],
  );
  const availableToneOptions = useMemo(
    () => filterOptionsForProject(toneOptions, isNsfwProject),
    [isNsfwProject],
  );
  const availablePaceOptions = useMemo(
    () => filterOptionsForProject(paceOptions, isNsfwProject),
    [isNsfwProject],
  );
  const summaryRows = useMemo(() => createStoryParametersSummaryRows(parameters), [parameters]);
  const activePresetId = useMemo(() => findMatchingPresetId(parameters), [parameters]);

  useEffect(() => {
    let cancelled = false;

    async function loadParametersScreen(): Promise<void> {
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
        setParameters(
          normalizeParametersForProject(
            storySetup.parameters ?? createDefaultStoryParameters(),
            loadedProject.nsfw,
          ),
        );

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

    void loadParametersScreen();

    return () => {
      cancelled = true;
    };
  }, [projectId]);

  async function handleSaveParameters(): Promise<void> {
    if (loadStatus !== 'loaded' || saveStatus === 'saving') {
      return;
    }

    setSaveStatus('saving');
    setSaveErrorMessage('');

    try {
      const nextParameters = normalizeParametersForProject(parameters, isNsfwProject);
      const updatedProject = await window.infinity.projects.updateStoryParameters({
        projectId,
        parameters: nextParameters,
      });

      setProject(updatedProject);
      setParameters(
        normalizeParametersForProject(
          updatedProject.storySetup?.parameters ?? nextParameters,
          updatedProject.nsfw,
        ),
      );
      setSaveStatus('saved');
    } catch (error) {
      setSaveErrorMessage(getStoryParametersErrorMessage(error));
      setSaveStatus('error');
    }
  }

  function handleBack(): void {
    void onBackToProject();
  }

  function handleDiscussWithCopilot(): void {
    openCopilotPanel({ prompt: 'Помоги настроить параметры истории: ' });
  }

  function handlePresetApply(presetId: string): void {
    const preset = storyParameterPresets.find((entry) => entry.id === presetId);

    if (!preset) {
      return;
    }

    setParameters(applyPresetToParameters(preset, isNsfwProject));
    setSaveErrorMessage('');
    setSaveStatus('idle');
  }

  function updateParameters(patch: Partial<StoryParameters>): void {
    setParameters((current) => ({ ...current, ...patch }));
    setSaveErrorMessage('');
    setSaveStatus('idle');
  }

  function updateGenreDynamics(key: keyof StoryParameters['genreDynamics'], value: string): void {
    setParameters((current) => ({
      ...current,
      genreDynamics: {
        ...current.genreDynamics,
        [key]: value,
      },
    }));
    setSaveErrorMessage('');
    setSaveStatus('idle');
  }

  function toggleGenre(genre: StoryParameters['genres'][number]): void {
    setParameters((current) => {
      const selected = current.genres.includes(genre);

      if (selected && current.genres.length === 1) {
        return current;
      }

      return {
        ...current,
        genres: selected
          ? current.genres.filter((value) => value !== genre)
          : [...current.genres, genre],
      };
    });
    setSaveErrorMessage('');
    setSaveStatus('idle');
  }

  function toggleTone(tone: StoryParameters['toneTags'][number]): void {
    setParameters((current) => {
      const selected = current.toneTags.includes(tone);

      if (selected && current.toneTags.length === 1) {
        return current;
      }

      return {
        ...current,
        toneTags: selected
          ? current.toneTags.filter((value) => value !== tone)
          : [...current.toneTags, tone],
      };
    });
    setSaveErrorMessage('');
    setSaveStatus('idle');
  }

  return (
    <section aria-labelledby="story-parameters-title" className={styles.screen}>
      <StoryParametersScreenHeader
        loadStatus={loadStatus}
        onBack={handleBack}
        onDiscussWithCopilot={handleDiscussWithCopilot}
        onSave={() => void handleSaveParameters()}
        projectTitle={project?.title ?? null}
        saveErrorMessage={saveErrorMessage}
        saveStatus={saveStatus}
      />
      {saveStatus === 'error' && saveErrorMessage.length > 0 ? (
        <p className={styles.saveError} role="alert">
          {saveErrorMessage}
        </p>
      ) : null}

      {renderContent()}
    </section>
  );

  function renderContent(): JSX.Element {
    if (loadStatus !== 'loaded') {
      return <StoryParametersScreenMessage loadStatus={loadStatus} />;
    }

    return (
      <StoryParametersScreenContent
        activePresetId={activePresetId}
        availableGenreOptions={availableGenreOptions}
        availablePaceOptions={availablePaceOptions}
        availableToneOptions={availableToneOptions}
        catalogVisible={catalogVisible}
        onCatalogToggle={() => setCatalogVisible((current) => !current)}
        onGenreDynamicsChange={updateGenreDynamics}
        onGenreToggle={toggleGenre}
        onParametersChange={updateParameters}
        onPresetApply={handlePresetApply}
        onSubmit={(event) => {
          event.preventDefault();
          void handleSaveParameters();
        }}
        onToneToggle={toggleTone}
        parameters={parameters}
        summaryRows={summaryRows}
      />
    );
  }
}
