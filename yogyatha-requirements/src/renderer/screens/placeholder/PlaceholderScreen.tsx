import { PageHeader } from '../../shell/PageHeader';
import type { RouteDef } from '../../routes';
import styles from './PlaceholderScreen.module.css';

export function PlaceholderScreen({ route }: { route: RouteDef }) {
  return (
    <>
      <PageHeader title={route.title} subtitle={route.subtitle} />
      <div className={styles.content} />
    </>
  );
}
