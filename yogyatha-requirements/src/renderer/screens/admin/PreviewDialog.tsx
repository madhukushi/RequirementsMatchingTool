import { useEffect, useMemo, useState } from 'react';
import type { FormDefinition, ListOptionRecord, Party } from '../../../shared/types';
import { Button } from '../../components/Button';
import { Dialog } from '../../components/Dialog';
import { FormRenderer } from '../../forms/FormRenderer';
import { listKeysOf, stateFromValues, tidy, type FieldValue, type FormState } from '../../forms/formModel';
import { strings } from '../../strings';
import styles from './PreviewDialog.module.css';

const t = strings.admin.previewDialog;

interface PreviewDialogProps {
  party: Party;
  def: FormDefinition;
  /** There are unpublished edits in what is shown. */
  draft: boolean;
  onClose: () => void;
}

/** Shows the form as staff will see it after Publish. Typing works, but nothing is saved. */
export function PreviewDialog({ party, def, draft, onClose }: PreviewDialogProps) {
  const [state, setState] = useState<FormState>(() => stateFromValues(def, { party }));
  const [options, setOptions] = useState<Record<string, ListOptionRecord[]>>({});
  const keys = useMemo(() => listKeysOf(def), [def]);

  useEffect(() => {
    let cancelled = false;
    void Promise.all(keys.map((k) => window.api.lists.options(k))).then((results) => {
      if (cancelled) return;
      const next: Record<string, ListOptionRecord[]> = {};
      results.forEach((res, i) => {
        if (res.ok) next[keys[i] as string] = res.data;
      });
      setOptions(next);
    });
    return () => {
      cancelled = true;
    };
  }, [keys]);

  const onChange = (key: string, value: FieldValue) => setState((s) => ({ ...s, [key]: value }));

  return (
    <Dialog
      open
      wide
      title={t.title(strings.party[party])}
      onClose={onClose}
      actions={<Button onClick={onClose}>{t.close}</Button>}
    >
      <p className={styles.note}>
        {t.note}
        {draft ? ` ${t.withDraft}` : ''}
      </p>
      <div className={styles.frame}>
        <FormRenderer
          form={def}
          party={party}
          onPartyChange={() => undefined}
          state={state}
          errors={{}}
          options={options}
          onChange={onChange}
          onBlur={(key) => {
            const f = def.fields.find((x) => x.key === key);
            if (f) setState((s) => ({ ...s, [key]: tidy(f, s[key]) }));
          }}
        />
      </div>
    </Dialog>
  );
}
