import React from 'react';
import { Modal } from '../ui/Modal';
import { Button } from '../ui/Button';
import type { Book } from '../../api/books';
import { Star, BookOpen, Calendar, Plus, Check } from 'lucide-react';
import { Badge } from '../ui/Badge';

interface BookDetailModalProps {
  book: Book | null;
  isOpen: boolean;
  onClose: () => void;
  onSelectBook?: (book: Book) => void;
  isSelected?: boolean;
}

export const BookDetailModal: React.FC<BookDetailModalProps> = ({
  book,
  isOpen,
  onClose,
  onSelectBook,
  isSelected = false,
}) => {
  if (!book) return null;

  return (
    <Modal isOpen={isOpen} onClose={onClose} maxWidth="lg" title={book.title}>
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-6">
        <div className="sm:col-span-1">
          <div className="relative aspect-[3/4] rounded-[12px] overflow-hidden border border-[#1d1d1f]/10 bg-[#f0f0f2]">
            <img src={book.coverImage} alt={book.title} className="w-full h-full object-cover" />
            {book.badge && (
              <div className="absolute top-2.5 left-2.5">
                <Badge variant="light">{book.badge}</Badge>
              </div>
            )}
          </div>
        </div>

        <div className="sm:col-span-2 space-y-4 flex flex-col justify-between">
          <div>
            <div className="flex items-center gap-3 mb-2">
              <span className="text-xs font-medium text-[#6e6e73] uppercase tracking-wider">
                {book.genre}
              </span>
              {book.rating !== null && (
                <div className="flex items-center gap-1 text-xs font-semibold text-[#1d1d1f] tabular-nums">
                  <Star className="w-3.5 h-3.5 fill-[#1d1d1f]" />
                  <span>{book.rating}</span>
                </div>
              )}
            </div>

            <h4 className="text-2xl font-heading font-semibold text-[#1d1d1f] leading-snug">
              {book.title}
            </h4>
            <p className="text-sm text-[#6e6e73] font-medium mb-4">By {book.author}</p>

            {book.blurb && (
              <p className="text-sm text-[#1d1d1f]/85 leading-relaxed bg-[#f5f5f7] p-4 rounded-[12px] border border-[#1d1d1f]/8">
                "{book.blurb}"
              </p>
            )}
          </div>

          <div className="space-y-4 pt-4 border-t border-[#1d1d1f]/10">
            <div className="flex items-center gap-6 text-xs text-[#6e6e73] tabular-nums">
              {book.pages ? (
                <div className="flex items-center gap-1.5">
                  <BookOpen className="w-4 h-4 text-[#1d1d1f]" />
                  <span>{book.pages} pages</span>
                </div>
              ) : null}
              {book.publishYear ? (
                <div className="flex items-center gap-1.5">
                  <Calendar className="w-4 h-4 text-[#1d1d1f]" />
                  <span>Published {book.publishYear}</span>
                </div>
              ) : null}
            </div>

            {onSelectBook && (
              <Button
                variant={isSelected ? 'secondary' : 'primary'}
                size="md"
                fullWidth
                onClick={() => {
                  onSelectBook(book);
                  onClose();
                }}
                icon={isSelected ? <Check className="w-4 h-4" /> : <Plus className="w-4 h-4" />}
              >
                {isSelected ? 'Selected for monthly box' : 'Add to monthly box'}
              </Button>
            )}
          </div>
        </div>
      </div>
    </Modal>
  );
};
