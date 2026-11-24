import type { Locale } from '../../shared/i18n/locale'
import tunaFraudImg from './assets/blog-1.webp'
import algalFermentationImg from './assets/blog-2.webp'
import mycoBeansImg from './assets/blog-3.webp'
import safetyChartImg from './assets/blog-safety-chart.webp'
import detectionPredictionImg from './assets/DetectionToPrediction.webp'
import labResearchImg from './assets/Labpic.webp'

type StoryCopy = {
  readonly date: string
  readonly title: string
  readonly body: string
}

type StoryBase = {
  readonly copy: Record<Locale, StoryCopy>
  readonly image: string
  readonly width: number
  readonly height: number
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
    copy: {
      en: {
        date: '6 Aug 2026',
        title: 'CoE-GFS and Agilent Technologies Explore Collaboration in Advanced Analytical Technologies and Capacity Building',
        body: 'Strengthening university–industry collaboration in advanced analytical science.',
      },
      th: {
        date: '6 ส.ค. 2569',
        title: 'CoE-GFS และ Agilent Technologies หารือความร่วมมือด้านเทคโนโลยีการวิเคราะห์ขั้นสูงและการพัฒนาบุคลากร',
        body: 'ส่งเสริมความร่วมมือระหว่างมหาวิทยาลัยกับภาคอุตสาหกรรมด้านวิทยาศาสตร์การวิเคราะห์ขั้นสูง',
      },
    },
    image: safetyChartImg,
    width: 1024,
    height: 1024,
  },
  {
    kind: 'news',
    copy: {
      en: {
        date: '30 Jul 2026',
        title: 'Thailand Selected to Join the IAEA Coordinated Research Project on Seafood Authenticity',
        body: 'Building global research partnerships for trusted and sustainable food systems.',
      },
      th: {
        date: '30 ก.ค. 2569',
        title: 'ประเทศไทยได้รับคัดเลือกให้เข้าร่วมโครงการวิจัยของ IAEA ด้านการตรวจสอบความแท้ของอาหารทะเล',
        body: 'สร้างความร่วมมือด้านการวิจัยระดับโลกเพื่อระบบอาหารที่เชื่อถือได้และยั่งยืน',
      },
    },
    image: detectionPredictionImg,
    width: 1000,
    height: 1000,
  },
  {
    kind: 'news',
    copy: {
      en: {
        date: '14 Jul 2026',
        title: 'CoE-GFS Brings Together Global Experts to Advance Research Collaboration',
        body: 'A strategic forum for research–industry collaboration on food systems.',
      },
      th: {
        date: '14 ก.ค. 2569',
        title: 'CoE-GFS รวมผู้เชี่ยวชาญจากนานาชาติเพื่อขับเคลื่อนความร่วมมือด้านการวิจัย',
        body: 'เวทีหารือความร่วมมือระหว่างนักวิจัยกับภาคอุตสาหกรรมด้านระบบอาหาร',
      },
    },
    image: labResearchImg,
    width: 1000,
    height: 1000,
  },
] as const satisfies readonly NewsStory[]

export const projects = [
  {
    kind: 'project',
    funder: 'IAEA',
    copy: {
      en: {
        date: 'Fiscal Year 2026–2030',
        title: 'Detecting Fraud in the Global Tuna Markets',
        body: 'Building reliable tools for seafood authenticity and traceability.',
      },
      th: {
        date: 'ปีงบประมาณ 2569–2573',
        title: 'การตรวจจับการฉ้อโกงในตลาดปลาทูน่าโลก',
        body: 'พัฒนาเครื่องมือที่เชื่อถือได้สำหรับตรวจสอบความแท้และติดตามแหล่งที่มาของอาหารทะเล',
      },
    },
    image: tunaFraudImg,
    width: 1200,
    height: 899,
  },
  {
    kind: 'project',
    funder: 'PMU-B',
    copy: {
      en: {
        date: 'Fiscal Year 2026',
        title: 'Precision Fermentation for Algal Cultivation',
        body: 'High-value biomass and biomolecules at industrial scale.',
      },
      th: {
        date: 'ปีงบประมาณ 2569',
        title: 'การหมักแบบแม่นยำเพื่อเพาะเลี้ยงสาหร่าย',
        body: 'ผลิตชีวมวลและชีวโมเลกุลมูลค่าสูงในระดับอุตสาหกรรม',
      },
    },
    image: algalFermentationImg,
    width: 512,
    height: 512,
  },
  {
    kind: 'project',
    funder: 'Horizon Europe',
    copy: {
      en: {
        date: 'Fiscal Year 2024–2027',
        title: 'MYCOBEANS: Mycotoxin Risk in Beans',
        body: 'A global alliance for climate resilience.',
      },
      th: {
        date: 'ปีงบประมาณ 2567–2570',
        title: 'MYCOBEANS: ความเสี่ยงจากสารพิษของเชื้อราในถั่ว',
        body: 'เครือข่ายความร่วมมือระดับโลกเพื่อรับมือกับการเปลี่ยนแปลงสภาพภูมิอากาศ',
      },
    },
    image: mycoBeansImg,
    width: 512,
    height: 512,
  },
] as const satisfies readonly ProjectStory[]
