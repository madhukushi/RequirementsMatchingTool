import { strings } from '../strings';
import styles from './PartyTag.module.css';

export type Party = 'buyer' | 'seller' | 'builder';

export function PartyTag({ party }: { party: Party }) {
  return <span className={`${styles.tag} ${styles[party]} text-small-strong`}>{strings.party[party]}</span>;
}
