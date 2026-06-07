type StoryHubExtractionPipelineResetter = (state: null) => void;
type StoryHubExtractionBusyResetter = (isBusy: false) => void;

export function createStoryHubExtractionCloseHandler(
  setPipeline: StoryHubExtractionPipelineResetter,
  setIsBusy: StoryHubExtractionBusyResetter,
): () => void {
  return (): void => {
    setPipeline(null);
    setIsBusy(false);
  };
}
