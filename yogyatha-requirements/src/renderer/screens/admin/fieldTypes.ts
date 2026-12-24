import type { FieldDefinition, InputType } from '../../../shared/types';
import type { LucideIcon } from '../../components/icons';
import {
  Calendar,
  Check,
  ChevronDown,
  FileText,
  Hash,
  ImagePlus,
  IndianRupee,
  List,
  MapPin,
  Paperclip,
  Phone,
  Search,
  Type,
} from '../../components/icons';
import { strings } from '../../strings';

const t = strings.admin;

/** The icon beside each kind of answer, in the table of fields. */
export const typeIcon: Record<InputType, LucideIcon> = {
  shortText: Type,
  longText: FileText,
  number: Hash,
  priceRange: IndianRupee,
  mobile: Phone,
  dropdown: ChevronDown,
  autoMatch: Search,
  mapLink: MapPin,
  date: Calendar,
  yesNo: Check,
  photos: ImagePlus,
  file: Paperclip,
  partySwitch: List,
  chips: List,
  multiField: List,
};

/** The cards in the Add a field dialog use a list icon for Dropdown, as in the design. */
export const cardIcon = (type: InputType): LucideIcon => (type === 'dropdown' ? List : typeIcon[type]);

type AddableType = keyof typeof t.types;
const isAddable = (type: InputType): type is AddableType => type in t.types;

/** "Auto-match: Areas", "Mobile number", "Photos, up to 10": the Input type column. */
export function typeLine(field: FieldDefinition, listName: (key: string) => string): string {
  const list = field.listKey ? listName(field.listKey) : '';
  switch (field.input) {
    case 'partySwitch':
      return t.typeLine.partySwitch;
    case 'photos':
      return t.typeLine.photos;
    case 'chips':
      return t.typeLine.chips(list);
    case 'multiField':
      return t.typeLine.multiField;
    case 'dropdown':
      return t.typeLine.dropdown(list);
    case 'autoMatch':
      return t.typeLine.autoMatch(list);
    default:
      return isAddable(field.input) ? t.types[field.input].name : field.input;
  }
}

/** The name of the kind of answer on its own. */
export const typeName = (type: InputType): string =>
  isAddable(type) ? t.types[type].name : type === 'partySwitch' ? t.typeLine.partySwitch : type;
