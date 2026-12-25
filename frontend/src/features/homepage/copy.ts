import { appCopy, type AppMessages, type Locale } from '../../shared/i18n/locale'

type WorkflowStep = {
  readonly title: string
  readonly detail: string
}

type FeatureCard = {
  readonly title: string
  readonly text: string
}

export type HomeCopy = AppMessages & {
  readonly heroEyebrow: string
  readonly heroTitle: readonly [string, string]
  readonly intro: string
  readonly heroImageAlt: string
  readonly discover: string
  readonly exploreDashboard: string
  readonly researcherSignIn: string
  readonly openWorkspace: string
  readonly heroWorkflow: {
    readonly title: string
    readonly steps: readonly [WorkflowStep, WorkflowStep, WorkflowStep]
  }
  readonly highlightsEyebrow: string
  readonly highlights: string
  readonly metrics: string
  readonly statLabels: readonly [string, string, string, string, string]
  readonly features: readonly [FeatureCard, FeatureCard, FeatureCard]
  readonly newsIntro: string
  readonly projectsIntro: string
  readonly funder: string
  readonly partnersTitle: string
  readonly partnersIntro: string
  readonly partnerCountries: string
  readonly showPartners: string
  readonly hidePartners: string
  readonly partnerMap: string
  readonly findPartner: string
  readonly aboutTitle: string
  readonly aboutText: string
  readonly secure: string
  readonly sharedData: string
}

export const homeCopy = {
  en: {
    ...appCopy.en,
    heroEyebrow: 'Thammasat University · Center of Excellence in Global Food Security',
    heroTitle: ['Unleash Global', 'Food Security'],
    intro: 'CoE-GFS advances science, innovation, and partnerships for safe and sustainable food systems.',
    heroImageAlt: 'Gloved hands collect rice panicles for sampling in a field.',
    discover: 'Discover more',
    exploreDashboard: 'Explore Public Dashboard',
    researcherSignIn: 'Researcher Sign In',
    openWorkspace: 'Open Lab Workspace',
    heroWorkflow: {
      title: 'From sample to dashboard',
      steps: [
        { title: 'Register & Track Samples', detail: 'Record collection location, commodity, and lifecycle status.' },
        { title: '41-Toxin LC-MS/MS Results', detail: 'Exact decimal concentrations (µg/kg) and <LOD tracking.' },
        { title: 'Surveillance Dashboard', detail: 'Explore detection rates, provincial risk, and weather trends.' },
      ],
    },
    highlightsEyebrow: 'It all starts here',
    highlights: "CoE-GFS is Thailand's hub for food security research.",
    metrics: 'At a glance',
    statLabels: ['Researchers & students', 'Active projects', 'Publications / posters', 'Visits & engagement', 'International partners'],
    features: [
      { title: 'University', text: 'Part of the Faculty of Science and Technology, Thammasat University.' },
      { title: 'Interdisciplinary Research', text: 'Spanning agriculture, biotech, safety, authenticity, omics, and One Health.' },
      { title: 'International', text: 'Partners across Europe, Asia, the Americas, and Oceania.' },
    ],
    newsIntro: 'Latest from CoE-GFS',
    projectsIntro: 'Featured research projects from CoE-GFS',
    funder: 'Funder',
    partnersTitle: 'CoE-GFS international collaboration networks',
    partnersIntro: 'Leading research institutions, industry partners, and international organizations across more than 20 countries.',
    partnerCountries: 'Partner countries',
    showPartners: 'View all partners',
    hidePartners: 'Show fewer partners',
    partnerMap: 'Partner location map',
    findPartner: 'Choose a country to view its partner location.',
    aboutTitle: 'Food science for a safer, sustainable future.',
    aboutText: 'The Thammasat University Center of Excellence in Global Food Security advances research and knowledge in Food Science, Food Safety and Food Security at regional and international levels.',
    secure: 'Secure research access',
    sharedData: 'Built for shared data',
  },
  th: {
    ...appCopy.th,
    heroEyebrow: 'มหาวิทยาลัยธรรมศาสตร์ · ศูนย์ความเป็นเลิศด้านความมั่นคงทางอาหารระดับโลก',
    heroTitle: ['ปลดล็อก', 'ความมั่นคงทางอาหารระดับโลก'],
    intro: 'CoE-GFS ขับเคลื่อนวิทยาศาสตร์ นวัตกรรม และเครือข่ายความร่วมมือ เพื่อระบบอาหารที่ปลอดภัยและยั่งยืน',
    heroImageAlt: 'มือที่สวมถุงมือกำลังเก็บตัวอย่างรวงข้าวในนา',
    discover: 'ค้นพบเพิ่มเติม',
    exploreDashboard: 'ดูแดชบอร์ดสาธารณะ',
    researcherSignIn: 'เข้าสู่ระบบนักวิจัย',
    openWorkspace: 'เปิดพื้นที่ห้องแล็บ',
    heroWorkflow: {
      title: 'จากตัวอย่างข้าวสู่แดชบอร์ด',
      steps: [
        { title: 'ลงทะเบียนและติดตามตัวอย่าง', detail: 'บันทึกพื้นที่เก็บ ชนิดสินค้า และสถานะการทำงาน' },
        { title: 'ผลวิเคราะห์สารพิษ 41 ชนิด', detail: 'รักษาค่าทศนิยมแม่นยำ (µg/kg) และสถานะ <LOD' },
        { title: 'แดชบอร์ดเฝ้าระวังความเสี่ยง', detail: 'วิเคราะห์อัตราการตรวจพบ พื้นที่เสี่ยง และสภาพอากาศ' },
      ],
    },
    highlightsEyebrow: 'จุดเริ่มต้นของทุกอย่าง',
    highlights: 'CoE-GFS คือศูนย์กลางการวิจัยความมั่นคงทางอาหารของประเทศไทย',
    metrics: 'ภาพรวมโดยย่อ',
    statLabels: ['นักวิจัยและนักศึกษา', 'โครงการวิจัยที่ดำเนินอยู่', 'ผลงานตีพิมพ์ / โปสเตอร์', 'การเข้าร่วมและภารกิจ', 'พันธมิตรระดับนานาชาติ'],
    features: [
      { title: 'มหาวิทยาลัย', text: 'สังกัดคณะวิทยาศาสตร์และเทคโนโลยี มหาวิทยาลัยธรรมศาสตร์' },
      { title: 'งานวิจัยสหวิชาชีพ', text: 'ครอบคลุมเกษตร เทคโนโลยีชีวภาพ ความปลอดภัยอาหาร การปลอมแปลงอาหาร โอมิกส์ และ One Health' },
      { title: 'นานาชาติ', text: 'พันธมิตรทั่วยุโรป เอเชีย อเมริกา และโอเชียเนีย' },
    ],
    newsIntro: 'ข่าวสารล่าสุดจาก CoE-GFS',
    projectsIntro: 'โครงการวิจัยเด่นของ CoE-GFS',
    funder: 'แหล่งทุน',
    partnersTitle: 'เครือข่ายความร่วมมือระดับนานาชาติของ CoE-GFS',
    partnersIntro: 'สถาบันวิจัยชั้นนำ ภาคีเครือข่ายอุตสาหกรรม และองค์กรระหว่างประเทศในกว่า 20 ประเทศ',
    partnerCountries: 'ประเทศในเครือข่ายพันธมิตร',
    showPartners: 'ดูพันธมิตรทั้งหมด',
    hidePartners: 'ย่อรายการพันธมิตร',
    partnerMap: 'แผนที่สถาบันพันธมิตร',
    findPartner: 'เลือกประเทศเพื่อดูตำแหน่งของสถาบันพันธมิตร',
    aboutTitle: 'วิทยาศาสตร์อาหารเพื่ออนาคตที่ปลอดภัยและยั่งยืน',
    aboutText: 'ศูนย์ความเป็นเลิศด้านความมั่นคงทางอาหารระดับโลก มหาวิทยาลัยธรรมศาสตร์ ขับเคลื่อนการวิจัยและความรู้ในระดับภูมิภาคและนานาชาติ',
    secure: 'การเข้าถึงงานวิจัยที่ปลอดภัย',
    sharedData: 'ออกแบบมาเพื่อข้อมูลส่วนรวม',
  },
} as const satisfies Record<Locale, HomeCopy>
