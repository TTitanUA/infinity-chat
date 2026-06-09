import type { ComponentProps, JSX } from 'react';
import styles from '../StorySessionScreen.module.css';
import { StorySessionComposer } from './StorySessionComposer';
import { StorySessionDialogs, type StorySessionDialogsProps } from './StorySessionDialogs';
import { StorySessionHeader, type StorySessionHeaderProps } from './StorySessionHeader';
import { StorySessionTranscript } from './StorySessionTranscript';

export type StorySessionScreenViewProps = {
  readonly composer: ComponentProps<typeof StorySessionComposer>;
  readonly dialogs: StorySessionDialogsProps;
  readonly header: StorySessionHeaderProps;
  readonly transcript: ComponentProps<typeof StorySessionTranscript>;
};

export function StorySessionScreenView({
  composer,
  dialogs,
  header,
  transcript,
}: StorySessionScreenViewProps): JSX.Element {
  return (
    <section className={styles.screen} aria-labelledby="story-session-title">
      <StorySessionHeader {...header} />

      <div className={styles.body}>
        <StorySessionTranscript {...transcript} />
        <StorySessionComposer {...composer} />
      </div>

      <StorySessionDialogs {...dialogs} />
    </section>
  );
}
