export type ArchiveItem = {
  id: string
  title: string
  date: string
  description: string
  tags: string[]
  imagePath: string
}

export const items: ArchiveItem[] = [
  {
    id: 'study-01',
    title: 'Study No. 01',
    date: '1957-04-12',
    description: 'TODO: Add a description.',
    tags: ['abstract', 'print'],
    imagePath: '/images/scan-01.svg',
  },
  {
    id: 'study-02',
    title: 'Study No. 02',
    date: '1961-09-03',
    description: 'TODO: Add a description.',
    tags: ['landscape', 'print'],
    imagePath: '/images/scan-02.svg',
  },
  {
    id: 'study-03',
    title: 'Study No. 03',
    date: '1964-02-18',
    description: 'TODO: Add a description.',
    tags: ['geometry', 'paper'],
    imagePath: '/images/scan-03.svg',
  },
  {
    id: 'study-04',
    title: 'Study No. 04',
    date: '1970-06-26',
    description: 'TODO: Add a description.',
    tags: ['botanical', 'print'],
    imagePath: '/images/scan-04.svg',
  },
  {
    id: 'study-05',
    title: 'Study No. 05',
    date: '1976-11-09',
    description: 'TODO: Add a description.',
    tags: ['abstract', 'paper'],
    imagePath: '/images/scan-05.svg',
  },
  {
    id: 'study-06',
    title: 'Study No. 06',
    date: '1982-03-15',
    description: 'TODO: Add a description.',
    tags: ['landscape', 'geometry'],
    imagePath: '/images/scan-06.svg',
  },
]
