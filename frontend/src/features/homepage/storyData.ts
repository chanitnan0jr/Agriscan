import image0 from './assets/blog-safety-chart.png'
import image1 from './assets/DetectionToPrediction.webp'
import image2 from './assets/Labpic.webp'
import image3 from './assets/blog-1.jpg'
import image4 from './assets/blog-2.jpg'
import image5 from './assets/blog-3.jpg'

type StoryBase = {
  readonly date: string
  readonly title: string
  readonly body: string
  readonly image: string
}

export type NewsStory = StoryBase & {
  readonly kind: 'news'
}

export type ProjectStory = StoryBase & {
  readonly kind: 'project'
  readonly funder: string
}

export type Story = NewsStory | ProjectStory

export const news = [
  {
    kind: 'news',
    date: '6 Aug 2026',
    title: 'CoE-GFS and Agilent Technologies Explore Collaboration in Advanced Analytical Technologies and Capacity Building',
    body: 'Strengthening university–industry collaboration in advanced analytical science.',
    image: image0,
  },
  {
    kind: 'news',
    date: '30 Jul 2026',
    title: 'Thailand Selected to Join the IAEA Coordinated Research Project on Seafood Authenticity',
    body: 'Building global research partnerships for trusted and sustainable food systems.',
    image: image1,
  },
  {
    kind: 'news',
    date: '14 Jul 2026',
    title: 'CoE-GFS Brings Together Global Experts to Advance Research Collaboration',
    body: 'A strategic forum for research–industry collaboration on food systems.',
    image: image2,
  },
] as const satisfies readonly NewsStory[]

export const projects = [
  {
    kind: 'project',
    date: 'Fiscal Year 2026–2030',
    title: 'Detecting Fraud in the Global Tuna Markets',
    funder: 'IAEA',
    body: 'Building reliable tools for seafood authenticity and traceability.',
    image: image3,
  },
  {
    kind: 'project',
    date: 'Fiscal Year 2026',
    title: 'Precision Fermentation for Algal Cultivation',
    funder: 'PMU-B',
    body: 'High-value biomass and biomolecules at industrial scale.',
    image: image4,
  },
  {
    kind: 'project',
    date: 'Fiscal Year 2024–2027',
    title: 'MYCOBEANS: Mycotoxin Risk in Beans',
    funder: 'Horizon Europe',
    body: 'A global alliance for climate resilience.',
    image: image5,
  },
] as const satisfies readonly ProjectStory[]
