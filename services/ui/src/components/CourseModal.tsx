import React, { useState } from 'react';
import { X, Search, BookOpen, ArrowRight } from 'lucide-react';
import { Course, Lecture } from '../types';

interface CourseModalProps {
  course: Course;
  selectedLectureId: string | null;
  onClose: () => void;
  onSelectLecture: (lecture: Lecture) => void;
  onStartPromptForLecture: (lecture: Lecture, prompt: string) => void;
}

export const CourseModal: React.FC<CourseModalProps> = ({
  course,
  selectedLectureId,
  onClose,
  onSelectLecture,
  onStartPromptForLecture,
}) => {
  const [query, setQuery] = useState('');

  const filteredLectures = course.lectures.filter((lec) => {
    const q = query.trim().toLowerCase();
    if (!q) return true;
    return (
      lec.title.toLowerCase().includes(q) ||
      lec.code.toLowerCase().includes(q) ||
      lec.overview.toLowerCase().includes(q) ||
      lec.topics.some((t) => t.toLowerCase().includes(q)) ||
      lec.keyTerms.some((k) => k.toLowerCase().includes(q))
    );
  });

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="course-modal-title"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-[780px] max-h-[84vh] flex flex-col rounded-2xl bg-[#101115] border border-white/[0.12] shadow-2xl overflow-hidden"
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-4 px-6 py-4 border-b border-white/[0.08]">
          <div>
            <h2 id="course-modal-title" className="text-[17px] font-semibold text-white">
              {course.title}
            </h2>
            <p className="text-[12.5px] text-zinc-400 mt-0.5 tabular-nums">
              {course.term} · {course.lectures.length} lectures total
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close syllabus"
            className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-white/[0.07] transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Search */}
        <div className="px-6 py-3 border-b border-white/[0.06] bg-[#0D0E12]">
          <div className="flex items-center gap-2.5 px-3.5 py-2 rounded-xl bg-[#14151B] border border-white/[0.09] focus-within:border-white/25">
            <Search className="w-4 h-4 text-zinc-400 shrink-0" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Filter modules, topics, or terms (e.g. Machine Learning, Java OOP, DataBase, Computer Networks)..."
              className="flex-1 bg-transparent text-[13.5px] text-white placeholder:text-zinc-500 focus:outline-none"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                className="text-[12px] text-zinc-400 hover:text-white"
              >
                Clear
              </button>
            )}
          </div>
        </div>

        {/* Lecture list */}
        <div className="flex-1 min-h-0 overflow-y-auto quri-scrollbar divide-y divide-white/[0.06] px-6">
          {filteredLectures.length === 0 ? (
            <div className="py-12 text-center text-[13.5px] text-zinc-500">
              No lectures match &ldquo;{query}&rdquo;.
            </div>
          ) : (
            filteredLectures.map((lecture) => {
              const isSelected = lecture.id === selectedLectureId;
              return (
                <div key={lecture.id} className="py-4 flex flex-col sm:flex-row sm:items-start justify-between gap-4">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-[12px] text-zinc-500 tabular-nums">
                        {lecture.code}
                      </span>
                      <h3 className="text-[14.5px] font-semibold text-white">
                        {lecture.title}
                      </h3>
                      {lecture.scheduleDate && (
                        <span className="text-[12px] text-blue-400 tabular-nums">
                          · {lecture.scheduleDate}
                        </span>
                      )}
                    </div>
                    <p className="mt-1 text-[13px] text-zinc-400 leading-relaxed">
                      {lecture.overview}
                    </p>
                    <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-[12px] text-zinc-500">
                      {lecture.topics.map((topic, i) => (
                        <span key={topic}>
                          {i > 0 && <span className="mr-3 text-zinc-700">·</span>}
                          {topic}
                        </span>
                      ))}
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0 sm:pt-0.5">
                    <button
                      type="button"
                      onClick={() => {
                        onSelectLecture(lecture);
                        onClose();
                      }}
                      className={`px-3 py-1.5 rounded-lg text-[12.5px] font-medium border transition-colors whitespace-nowrap ${
                        isSelected
                          ? 'bg-white/10 border-white/25 text-white'
                          : 'bg-[#15171D] border-white/10 text-zinc-300 hover:text-white hover:border-white/20'
                      }`}
                    >
                      Focus lecture
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        onStartPromptForLecture(
                          lecture,
                          `Summarize ${lecture.code} ${lecture.title}`
                        );
                        onClose();
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white text-zinc-950 hover:bg-zinc-200 text-[12.5px] font-medium transition-colors whitespace-nowrap"
                    >
                      <BookOpen className="w-3.5 h-3.5" />
                      <span>Summarize</span>
                      <ArrowRight className="w-3 h-3" />
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};
