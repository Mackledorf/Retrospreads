export type ArchiveItem = {
  id: string
  title: string
  date: string
  description: string
  tags: string[]
  imagePath: string
  tileSource?: string
}

const sampleItems: Omit<ArchiveItem, 'description' | 'imagePath'>[] = [
  {
    id: 'study-01',
    title: 'Study No. 01',
    date: '1957-04-12',
    tags: ['abstract', 'print'],
    tileSource: '/images/viewer-test/test-scan.dzi',
  },
  { id: 'study-02', title: 'Study No. 02', date: '1961-09-03', tags: ['landscape', 'print'] },
  { id: 'study-03', title: 'Study No. 03', date: '1964-02-18', tags: ['geometry', 'paper'] },
  { id: 'study-04', title: 'Study No. 04', date: '1970-06-26', tags: ['botanical', 'print'] },
  { id: 'study-05', title: 'Study No. 05', date: '1976-11-09', tags: ['abstract', 'paper'] },
  { id: 'study-06', title: 'Study No. 06', date: '1982-03-15', tags: ['landscape', 'geometry'] },
  { id: 'study-07', title: 'Study No. 07', date: '1954-01-22', tags: ['family', 'portrait'] },
  { id: 'study-08', title: 'Study No. 08', date: '1959-07-14', tags: ['architecture', 'ink'] },
  { id: 'study-09', title: 'Study No. 09', date: '1962-03-08', tags: ['botanical', 'study'] },
  { id: 'study-10', title: 'Study No. 10', date: '1968-12-19', tags: ['map', 'hand-drawn'] },
  { id: 'study-11', title: 'Study No. 11', date: '1972-05-04', tags: ['family', 'collage'] },
  { id: 'study-12', title: 'Study No. 12', date: '1978-10-27', tags: ['landscape', 'monochrome'] },
  { id: 'study-13', title: 'Study No. 13', date: '1984-02-11', tags: ['geometry', 'screenprint'] },
  { id: 'study-14', title: 'Study No. 14', date: '1988-08-16', tags: ['textile', 'pattern'] },
  { id: 'study-15', title: 'Study No. 15', date: '1952-06-30', tags: ['portrait', 'charcoal'] },
  { id: 'study-16', title: 'Study No. 16', date: '1956-11-02', tags: ['botanical', 'watercolor'] },
  { id: 'study-17', title: 'Study No. 17', date: '1960-04-25', tags: ['architecture', 'geometry'] },
  { id: 'study-18', title: 'Study No. 18', date: '1965-09-13', tags: ['family', 'photograph'] },
  { id: 'study-19', title: 'Study No. 19', date: '1971-02-06', tags: ['landscape', 'etching'] },
  { id: 'study-20', title: 'Study No. 20', date: '1975-07-21', tags: ['abstract', 'color'] },
  { id: 'study-21', title: 'Study No. 21', date: '1980-12-05', tags: ['map', 'print'] },
  { id: 'study-22', title: 'Study No. 22', date: '1986-03-17', tags: ['textile', 'botanical'] },
  { id: 'study-23', title: 'Study No. 23', date: '1990-10-09', tags: ['family', 'portrait'] },
  { id: 'study-24', title: 'Study No. 24', date: '1953-05-18', tags: ['monochrome', 'ink'] },
  { id: 'study-25', title: 'Study No. 25', date: '1958-02-23', tags: ['landscape', 'watercolor'] },
  { id: 'study-26', title: 'Study No. 26', date: '1963-06-01', tags: ['collage', 'paper'] },
  { id: 'study-27', title: 'Study No. 27', date: '1967-11-12', tags: ['geometry', 'color'] },
  { id: 'study-28', title: 'Study No. 28', date: '1973-04-29', tags: ['architecture', 'print'] },
  { id: 'study-29', title: 'Study No. 29', date: '1979-08-07', tags: ['botanical', 'etching'] },
  { id: 'study-30', title: 'Study No. 30', date: '1983-01-16', tags: ['abstract', 'screenprint'] },
  { id: 'study-31', title: 'Study No. 31', date: '1987-05-28', tags: ['family', 'hand-drawn'] },
  { id: 'study-32', title: 'Study No. 32', date: '1991-09-02', tags: ['map', 'monochrome'] },
  { id: 'study-33', title: 'Study No. 33', date: '1955-12-14', tags: ['textile', 'pattern'] },
  { id: 'study-34', title: 'Study No. 34', date: '1966-07-03', tags: ['portrait', 'charcoal'] },
  { id: 'study-35', title: 'Study No. 35', date: '1974-03-20', tags: ['landscape', 'color'] },
  { id: 'study-36', title: 'Study No. 36', date: '1981-06-10', tags: ['collage', 'abstract'] },
  { id: 'study-37', title: 'Study No. 37', date: '1989-12-24', tags: ['botanical', 'ink'] },
  { id: 'study-38', title: 'Study No. 38', date: '1993-02-15', tags: [] },
  { id: 'study-39', title: 'Study No. 39', date: '1995-08-31', tags: ['geometry', 'paper'] },
  { id: 'study-40', title: 'Study No. 40', date: '1998-04-06', tags: ['family', 'print'] },
]

export const items: ArchiveItem[] = sampleItems.map((item, index) => ({
  ...item,
  description: 'TODO: Add a description.',
  imagePath: `/images/scan-${String((index % 6) + 1).padStart(2, '0')}.svg`,
}))
