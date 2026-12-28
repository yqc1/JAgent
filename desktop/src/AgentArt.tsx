// Static vector artwork shared by the conversation, progress cards and inspector.
export function AgentSymbols() {
  return (
    <svg width="0" height="0" aria-hidden="true" className="crew-symbols">
      <defs>
        <radialGradient id="ja3-deep" cx=".42" cy=".32" r=".69" fx=".31" fy=".25">
          <stop stopColor="#f9fdff" />
          <stop offset=".17" stopColor="#c8dcff" />
          <stop offset=".37" stopColor="#979dfc" />
          <stop offset=".65" stopColor="#6947ed" />
          <stop offset=".85" stopColor="#3830c7" />
          <stop offset="1" stopColor="#aa83fb" />
        </radialGradient>
        <linearGradient id="ja3-ribbon" x1=".03" y1=".15" x2=".94" y2=".87">
          <stop stopColor="#b6faff" />
          <stop offset=".16" stopColor="#617dfa" />
          <stop offset=".33" stopColor="#c2ebff" />
          <stop offset=".43" stopColor="#fff" />
          <stop offset=".59" stopColor="#a3a4ff" />
          <stop offset=".79" stopColor="#6e43fb" />
          <stop offset=".92" stopColor="#c9aafa" />
          <stop offset="1" stopColor="#fafcff" />
        </linearGradient>
        <linearGradient id="ja3-satin" x1=".24" y1="0" x2=".57" y2="1">
          <stop stopColor="#f7ffff" />
          <stop offset=".26" stopColor="#9fdaff" />
          <stop offset=".5" stopColor="#969dff" />
          <stop offset=".66" stopColor="#5542d3" />
          <stop offset=".82" stopColor="#b49dfe" />
          <stop offset="1" stopColor="#e8f6ff" />
        </linearGradient>
        <linearGradient id="ja3-water" x1=".15" y1="0" x2=".7" y2="1">
          <stop stopColor="#ffffff" stopOpacity=".9" />
          <stop offset=".37" stopColor="#fff" stopOpacity="0" />
          <stop offset=".87" stopColor="#fff" stopOpacity=".23" />
          <stop offset="1" stopColor="#fff" stopOpacity=".95" />
        </linearGradient>
        <radialGradient id="ja3-aurora" cx=".5" cy=".33" r=".67">
          <stop stopColor="#fff" stopOpacity=".2" />
          <stop offset=".65" stopColor="#fff" stopOpacity="0" />
          <stop offset=".9" stopColor="#f4feff" stopOpacity=".66" />
          <stop offset="1" stopColor="#a1fbff" />
        </radialGradient>
        <symbol id="ja3-core" viewBox="0 0 100 100">
          <circle cx="50" cy="50" r="46" fill="url(#ja3-deep)" />
          <path
            d="M8 62C7 31 41 38 54 19C58 13 60 10 61 6C74 11 84 18 90 30C87 61 61 66 42 65C23 64 14 68 13 76Z"
            fill="url(#ja3-ribbon)"
            opacity=".78"
          />
          <path
            d="M4 48C7.5 12 48 8 64 43C78 74 90 64 96 52C96 80 72 97 52 96C43 88 41 60 33 50C25 38 13 37 4 50Z"
            fill="url(#ja3-satin)"
            opacity=".95"
          />
          <path
            d="M18 83C28 80 43 70 46 55C52 22 75 11 88 25C94 32 97 44 96 54C90 39 72 34 65 51C56 74 53 91 35 93Z"
            fill="url(#ja3-ribbon)"
          />
          <path
            d="M10 69Q29 96 45 49T89 26M8 40C31 9 53 37 60 55S84 78 94 58"
            fill="none"
            stroke="#fcfeff"
            strokeWidth="1.5"
            opacity=".88"
          />
          <circle cx="50" cy="50" r="45" fill="url(#ja3-aurora)" stroke="url(#ja3-water)" strokeWidth="2.4" />
          <path
            d="M18 24Q34 5 59 11"
            fill="none"
            stroke="#fff"
            strokeLinecap="round"
            strokeWidth="3.4"
            opacity=".85"
          />
          <ellipse
            cx="21"
            cy="29"
            rx="4.4"
            ry="9"
            transform="rotate(37 21 29)"
            fill="#f9ffff"
            opacity=".68"
          />
        </symbol>
        <radialGradient id="ja3-glass" cx=".48" cy=".43" r=".6">
          <stop stopColor="#f1fcff" />
          <stop offset=".39" stopColor="#c4e7ff" />
          <stop offset=".67" stopColor="#79b8fb" />
          <stop offset=".8" stopColor="#a9d5f7" />
          <stop offset=".88" stopColor="#2b91ef" />
          <stop offset="1" stopColor="#5e51d7" />
        </radialGradient>
        <linearGradient id="ja3-edge" x1=".15" y1=".1" x2=".75" y2="1">
          <stop stopColor="#f6ffff" />
          <stop offset=".2" stopColor="#62edf8" />
          <stop offset=".36" stopColor="#8d9dff" />
          <stop offset=".58" stopColor="#fff" />
          <stop offset=".83" stopColor="#307fff" />
          <stop offset="1" stopColor="#5e50e9" />
        </linearGradient>
        <linearGradient id="ja3-eye" x1=".42" y1="0" x2=".59" y2="1">
          <stop stopColor="#22337f" />
          <stop offset=".25" stopColor="#0a1b53" />
          <stop offset=".7" stopColor="#0b2976" />
          <stop offset=".9" stopColor="#1a59c7" />
          <stop offset="1" stopColor="#80deff" />
        </linearGradient>
        <radialGradient id="ja3-shine">
          <stop stopColor="#fff" stopOpacity=".94" />
          <stop offset="1" stopColor="#fff" stopOpacity="0" />
        </radialGradient>
        <symbol id="ja3-drop" viewBox="0 0 100 100">
          <path
            d="M7 58C4 32 24 15 52 16C66 17 70 6 82 9C93 12 84 27 89 36C102 66 81 93 51 94C29 95 10 79 7 58Z"
            fill="url(#ja3-glass)"
            stroke="url(#ja3-edge)"
            strokeWidth="1.7"
          />
          <path
            d="M9 55C11 78 39 80 52 78C72 78 85 70 92 51C91 83 58 95 39 91C23 87 12 75 9 55Z"
            fill="url(#ja3-edge)"
            opacity=".68"
          />
          <path
            d="M18 52C16 24 39 17 55 20S81 4 85 16C79 12 79 32 61 31C39 28 27 33 18 52Z"
            fill="url(#ja3-water)"
          />
          <path
            d="M11 48C10 39 23 25 34 22M75 13Q83 9 86 15M17 75Q36 97 64 90"
            fill="none"
            stroke="#f7feff"
            strokeWidth="1.8"
            strokeLinecap="round"
            opacity=".84"
          />
          <path
            d="M23 35Q29 27 39 26"
            fill="none"
            stroke="#fff"
            strokeWidth="5"
            strokeLinecap="round"
            opacity=".89"
          />
          <path d="M17 63C24 81 65 90 83 65C71 92 29 91 17 63Z" fill="#c7ffff" opacity=".55" />
          <ellipse cx="83" cy="37" rx="4.5" ry="14" transform="rotate(-21 83 37)" fill="url(#ja3-shine)" />
          <g fill="url(#ja3-eye)" stroke="#4659b8" strokeWidth=".65">
            <rect x="31.5" y="42" width="10.2" height="23" rx="5.1" />
            <rect x="61.2" y="42" width="10.2" height="23" rx="5.1" />
          </g>
          <g fill="#fff" opacity=".94">
            <ellipse cx="35" cy="46.5" rx="1.5" ry="2.6" transform="rotate(18 35 46)" />
            <ellipse cx="64.7" cy="46.5" rx="1.5" ry="2.6" transform="rotate(18 65 46)" />
          </g>
          <ellipse cx="25" cy="65" rx="8" ry="5" fill="url(#ja3-shine)" opacity=".68" />
          <path d="M15 65Q24 89 57 88" stroke="#84fbff" strokeWidth="1.4" strokeLinecap="round" fill="none" />
        </symbol>
        <linearGradient id="ja3-cable" x1="0" y1="0" x2="1" y2="0">
          <stop stopColor="#4acdfc" />
          <stop offset=".27" stopColor="#649cfd" />
          <stop offset=".5" stopColor="#8563ff" />
          <stop offset=".75" stopColor="#946deb" />
          <stop offset="1" stopColor="#ef9382" />
        </linearGradient>
        <linearGradient id="ja3-nova" x1=".3" y1="0" x2=".55" y2="1">
          <stop stopColor="#fff5ee" />
          <stop offset=".24" stopColor="#ffcdab" />
          <stop offset=".55" stopColor="#ffa89f" />
          <stop offset=".78" stopColor="#ed818d" />
          <stop offset=".94" stopColor="#c969a3" />
          <stop offset="1" stopColor="#ffbdcb" />
        </linearGradient>
        <radialGradient id="ja3-nova-light" cx=".42" cy=".42" r=".62">
          <stop stopColor="#fff9ed" />
          <stop offset=".58" stopColor="#ffe8db" stopOpacity=".8" />
          <stop offset=".84" stopColor="#fcad9d" stopOpacity=".08" />
          <stop offset=".93" stopColor="#fff" stopOpacity=".5" />
          <stop offset="1" stopColor="#f8979f" />
        </radialGradient>
        <linearGradient id="ja3-nova-eye" x1="0" y1=".15" x2=".17" y2="1">
          <stop stopColor="#301939" />
          <stop offset=".73" stopColor="#57335e" />
          <stop offset="1" stopColor="#e56883" />
        </linearGradient>
        <symbol id="ja3-ember" viewBox="0 0 100 100">
          <g transform="rotate(-5 50 52)">
            <path
              id="ja3-shape"
              d="M9 34Q8 19 19 12Q26 10 39 19H61Q77 7 83 14Q91 20 90 38C96 49 96 67 87 78Q77 92 49 92C24 92 9 84 6 66Q4 49 9 34Z"
              fill="url(#ja3-nova)"
              stroke="#f2a09b"
              strokeWidth="1.25"
            />
            <path
              d="M9 34Q8 19 19 12Q26 10 39 19H61Q77 7 83 14Q91 20 90 38C96 49 96 67 87 78Q77 92 49 92C24 92 9 84 6 66Q4 49 9 34Z"
              fill="url(#ja3-nova-light)"
            />
            <path d="M14 54Q16 29 43 28Q72 23 84 47Q64 31 44 38Q22 38 14 54Z" fill="url(#ja3-water)" />
            <path
              d="M13 33Q14 8 29 19M72 18Q87 7 87 33M17 74Q26 92 65 87"
              fill="none"
              stroke="#fffce9"
              strokeWidth="2.5"
              strokeLinecap="round"
              opacity=".86"
            />
            <path d="M21 36Q24 30 34 29" stroke="#fff" strokeWidth="4.5" strokeLinecap="round" fill="none" />
            <path d="M16 64Q28 80 52 79Q79 78 87 61Q83 83 54 85Q20 85 16 64" fill="#fff4c6" opacity=".48" />
            <rect x="28" y="44" width="10" height="20.5" rx="5" fill="url(#ja3-nova-eye)" />
            <rect x="57" y="44" width="10" height="20.5" rx="5" fill="url(#ja3-nova-eye)" />
            <g fill="white">
              <ellipse cx="31.5" cy="48" rx="1.5" ry="2.2" />
              <ellipse cx="60.5" cy="48" rx="1.5" ry="2.2" />
            </g>
            <ellipse cx="78" cy="34" rx="9" ry="16" fill="url(#ja3-shine)" opacity=".5" />
          </g>
        </symbol>
      </defs>
    </svg>
  )
}

export function AgentArt({ index = 0, size = 30 }: { index?: number; size?: number }) {
  const symbol = index === 0 ? 'core' : index % 2 ? 'drop' : 'ember'
  return (
    <svg className="crew-avatar" data-person={index} width={size} height={size} aria-hidden="true">
      <use href={'#ja3-' + symbol} />
    </svg>
  )
}
export function FlowLines() {
  return (
    <svg viewBox="0 0 580 112" preserveAspectRatio="none" className="cables" fill="none" aria-hidden="true">
      <g stroke="url(#ja3-cable)" strokeWidth="1">
        <path d="M89 56C150 -7 215 109 290 56S417 -8 491 56" opacity=".32" />
        <path d="M89 56C155 125 222 2 290 56S424 116 491 56" opacity=".3" />
        <path d="M89 56C171 -23 201 145 290 56S426 -25 491 56" opacity=".16" />
        <path d="M89 56C147 34 201 76 290 56S429 75 491 56" opacity=".34" />
        <path d="M89 56C171 78 213 30 290 56S433 27 491 56" opacity=".24" />
        <path d="M89 56Q138 22 190 56T290 56Q340 23 390 56T491 56" strokeWidth="1.8" opacity=".78" />
      </g>
      <path
        d="M89 56Q138 22 190 56T290 56Q340 23 390 56T491 56"
        pathLength="170"
        stroke="url(#ja3-cable)"
        strokeLinecap="round"
        strokeWidth="4"
        className="pulse-flow"
        strokeDasharray="1 41.5"
      />
    </svg>
  )
}
