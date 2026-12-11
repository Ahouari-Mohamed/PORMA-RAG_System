import type { ChatThread, Course, Lecture, ScheduleEvent } from '../types.js';

export interface CourseKeyReference {
  id: string;
  code: string;
  title: string;
  qdrantCourse: string;
}

/**
 * Reference mapping from UI course modules to Qdrant `course` payload keys.
 * All module summaries, document lists, and answers are retrieved dynamically
 * from Qdrant via the retrieval/gateway services (no static course content).
 */
export const QDRANT_COURSE_REFERENCES: CourseKeyReference[] = [
  { id: 'mod-01', code: '01', title: 'Séries Temporelles', qdrantCourse: 'Series_Temporelles' },
  { id: 'mod-02', code: '02', title: 'Réseaux Informatiques', qdrantCourse: 'Reseaux' },
  { id: 'mod-03', code: '03', title: 'Machine Learning', qdrantCourse: 'Machine_Learning' },
  { id: 'mod-04', code: '04', title: 'Kotlin', qdrantCourse: 'Kotlin' },
  { id: 'mod-05', code: '05', title: 'Java POO', qdrantCourse: 'Java_POO' },
  { id: 'mod-06', code: '06', title: 'J2EE', qdrantCourse: 'J2EE' },
  { id: 'mod-07', code: '07', title: 'Internet des Objets (IoT)', qdrantCourse: 'IOT' },
  { id: 'mod-08', code: '08', title: 'Cybersécurité', qdrantCourse: 'Cyber_Security' },
  { id: 'mod-09', code: '09', title: 'Culture Entrepreneuriale', qdrantCourse: 'Culture_Entrepreneurial' },
  { id: 'mod-10', code: '10', title: 'Systèmes de Gestion de Contenu (CMS)', qdrantCourse: 'CMS' },
  { id: 'mod-11', code: '11', title: 'Bases de Données', qdrantCourse: 'BD' },
  { id: 'mod-12', code: '12', title: 'Apprentissage Automatique', qdrantCourse: 'Apprentissage_Auto' },
  { id: 'mod-13', code: '13', title: 'Anglais Technique', qdrantCourse: 'Anglais' },
];

export const COURSE_DATA: Course = {
  id: 'bachelor-of-excellence',
  title: 'Bachelor of Excellence',
  term: 'Qdrant Live Index',
  instructor: 'Corps enseignant Bachelor of Excellence',
  lectures: QDRANT_COURSE_REFERENCES.map((ref) => ({ ...ref })),
};

export interface LiveCourseOverview {
  course: string;
  total_chunks: number;
  document_count: number;
  documents: string[];
  preview?: string;
}

export function mergeLiveCoursesWithReferences(
  existingLectures: Lecture[],
  liveCourses: LiveCourseOverview[]
): Lecture[] {
  const byKey = new Map<string, LiveCourseOverview>();
  for (const item of liveCourses) {
    if (item?.course) {
      byKey.set(item.course, item);
    }
  }

  const seenKeys = new Set<string>();
  const merged: Lecture[] = existingLectures.map((lec) => {
    seenKeys.add(lec.qdrantCourse);
    const live = byKey.get(lec.qdrantCourse);
    if (!live) return lec;
    return {
      ...lec,
      totalChunks: live.total_chunks,
      documentCount: live.document_count,
      documents: lec.detailsLoaded ? lec.documents : live.documents,
      retrievedPreview: live.preview || lec.retrievedPreview,
    };
  });

  // Include any additional course keys present in Qdrant not yet in QDRANT_COURSE_REFERENCES
  let nextIndex = merged.length + 1;
  for (const live of liveCourses) {
    if (!live?.course || seenKeys.has(live.course)) continue;
    const code = String(nextIndex).padStart(2, '0');
    nextIndex += 1;
    merged.push({
      id: `mod-${live.course.toLowerCase()}`,
      code,
      title: live.course.replace(/_/g, ' '),
      qdrantCourse: live.course,
      totalChunks: live.total_chunks,
      documentCount: live.document_count,
      documents: live.documents,
      retrievedPreview: live.preview,
    });
  }

  return merged;
}

export const UPCOMING_SCHEDULE: ScheduleEvent[] = [];

export const INITIAL_CHATS: ChatThread[] = [];
