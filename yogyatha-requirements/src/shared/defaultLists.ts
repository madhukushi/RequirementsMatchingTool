import type { ListMode } from './types';

export interface DefaultOption {
  label: string;
  value: string;
  aliases?: string[];
  meta?: Record<string, unknown>;
}

export interface DefaultList {
  key: string;
  name: string;
  allowNew: boolean;
  mode: ListMode;
  options: DefaultOption[];
}

const area = (name: string, tamil: string, value: string): DefaultOption => ({
  label: `${name}, Chennai`,
  value,
  aliases: [name, tamil],
});

/** First and last stage cannot be renamed, deleted or reordered (docs/07 section C). */
export const defaultLists: DefaultList[] = [
  {
    key: 'propertyTypes',
    name: 'Property types',
    allowNew: false,
    mode: 'fixed',
    options: [
      { label: 'Apartment', value: 'apartment' },
      { label: 'Villa', value: 'villa' },
      { label: 'Land', value: 'land' },
      { label: 'Independent house', value: 'house' },
    ],
  },
  {
    key: 'sizes',
    name: 'Sizes',
    allowNew: false,
    mode: 'fixed',
    options: [
      { label: '1 BHK', value: '1bhk' },
      { label: '2 BHK', value: '2bhk' },
      { label: '3 BHK', value: '3bhk' },
      { label: '4 BHK', value: '4bhk' },
      { label: '1 ground', value: '1ground' },
      { label: '2 grounds', value: '2grounds' },
      { label: '3 grounds', value: '3grounds' },
      { label: '4 grounds or more', value: '4grounds' },
    ],
  },
  {
    key: 'stages',
    name: 'Stages',
    allowNew: false,
    mode: 'fixed',
    options: [
      { label: 'New', value: 'new', meta: { waitingOn: 'team', protected: true } },
      { label: 'Called', value: 'called', meta: { waitingOn: 'team' } },
      { label: 'Site visit', value: 'siteVisit', meta: { waitingOn: 'customer' } },
      { label: 'Negotiation', value: 'negotiation', meta: { waitingOn: 'md' } },
      { label: 'Closed', value: 'closed', meta: { waitingOn: 'none', protected: true } },
    ],
  },
  {
    key: 'areas',
    name: 'Areas',
    allowNew: true,
    mode: 'autoMatch',
    options: [
      area('Velachery', 'வேளச்சேரி', 'velachery'),
      area('Velappanchavadi', 'வேலப்பன்சாவடி', 'velappanchavadi'),
      { label: 'Vellore', value: 'vellore', aliases: ['வேலூர்'] },
      area('Adyar', 'அடையாறு', 'adyar'),
      area('Tambaram', 'தாம்பரம்', 'tambaram'),
      area('Sholinganallur', 'சோழிங்கநல்லூர்', 'sholinganallur'),
      area('Perungudi', 'பெருங்குடி', 'perungudi'),
      area('Medavakkam', 'மேடவாக்கம்', 'medavakkam'),
      area('Injambakkam', 'இஞ்சம்பாக்கம்', 'injambakkam'),
      area('Thoraipakkam', 'துரைப்பாக்கம்', 'thoraipakkam'),
      area('Adambakkam', 'ஆதம்பாக்கம்', 'adambakkam'),
      area('Pallikaranai', 'பள்ளிக்கரணை', 'pallikaranai'),
      area('Anna Nagar', 'அண்ணா நகர்', 'annanagar'),
      area('Porur', 'போரூர்', 'porur'),
    ],
  },
  { key: 'builders', name: 'Registered builders', allowNew: true, mode: 'autoMatch', options: [] },
  {
    key: 'documents',
    name: 'Documents',
    allowNew: false,
    mode: 'fixed',
    options: [
      { label: 'Title deed', value: 'titleDeed' },
      { label: 'Patta', value: 'patta' },
      { label: 'EC', value: 'ec' },
      { label: 'Approved plan', value: 'approvedPlan' },
    ],
  },
  {
    key: 'callWith',
    name: 'Call with',
    allowNew: false,
    mode: 'fixed',
    options: [
      { label: 'Buyer', value: 'buyer' },
      { label: 'Seller', value: 'seller' },
      { label: 'Builder', value: 'builder' },
    ],
  },
  {
    key: 'openTo',
    name: 'Open to',
    allowNew: false,
    mode: 'fixed',
    options: [
      { label: 'Selling flats', value: 'sellingFlats' },
      { label: 'Bulk booking', value: 'bulkBooking' },
      { label: 'Joint venture', value: 'jointVenture' },
    ],
  },
];
