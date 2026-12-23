import qinggeData from './schemes/qingge.json';
import claude80wData from './schemes/80w-claude.json';

export const SCHEMES = [
  {
    id: 'qingge',
    name: '庆哥方案',
    data: qinggeData,
  },
  {
    id: '80w-claude',
    name: '80w 驱动 claude',
    data: claude80wData,
  },
];
