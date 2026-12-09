// Every page banner reads the same way: a one-line title over a two-line
// description (`lines`). Both font sizes follow the width of the text column
// (cqw) so the lines don't break on narrower screens; phones are too narrow for
// that and are allowed to wrap.
export default function HeroBanner({ title, lines, imageSrc, imageAlt = "", className = "" }) {
  return (
    <section
      className={`w-full max-w-container_max_width mx-auto shrink-0 bg-[#F5F8FF] border border-blue-100/50 shadow-sm rounded-[2rem] flex flex-col md:flex-row md:justify-between md:items-center px-6 py-8 sm:px-10 sm:py-10 md:px-12 gap-6 md:gap-8 ${className}`}
    >
      <div className="text-left min-w-0 md:flex-1 break-keep [container-type:inline-size]">
        <h1 className="text-[length:clamp(1.25rem,5.5cqw,2rem)] font-extrabold text-gray-900 leading-[1.3] text-balance">
          {title}
        </h1>
        <p className="text-[length:clamp(0.8125rem,3.1cqw,0.9375rem)] text-gray-600 mt-4 md:mt-5 leading-relaxed">
          {lines.map((line) => (
            <span key={line} className="block">
              {line}
            </span>
          ))}
        </p>
      </div>
      {imageSrc && (
        <div className="w-32 sm:w-40 md:w-44 lg:w-[240px] md:h-40 flex-shrink-0 self-center">
          <img src={imageSrc} alt={imageAlt} className="w-full h-auto md:h-full object-contain object-bottom" />
        </div>
      )}
    </section>
  );
}
