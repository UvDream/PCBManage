<template>
  <!-- Decorative isometric schematic, independent of the interactive GLB viewer. -->
  <svg viewBox="0 -8 500 280" fill="none" aria-hidden="true">
    <defs>
      <linearGradient id="mask" x2="1" y2="1">
        <stop stop-color="#13556a"/><stop offset="1" stop-color="#093147"/>
      </linearGradient>
      <g id="plate">
        <rect x="-146" y="-103" width="292" height="206" rx="12"/>
      </g>
      <g id="pins">
        <rect v-for="i in 10" :key="i" :x="i*8-46" y="45" width="4" height="13" rx="1" fill="#b8e5ef"/>
      </g>
      <g id="res">
        <rect width="20" height="9" rx="2" fill="#a8d4df"/>
        <path fill="#0c1b30" d="M4 0h12v9H4z"/>
      </g>
    </defs>
    <g transform="translate(251 127) matrix(1.02 -.435 .83 .57 0 0)">
      <use href="#plate" transform="translate(-7 9)" fill="#072031" stroke="#218fa7"/>
      <use href="#plate" fill="url(#mask)" stroke="#60e2fa" stroke-width="1.5"/>
      <g v-for="a in [0,180]" :key="a" :transform="'rotate('+a+')'">
        <g stroke="#42bfd1" stroke-width="1.2">
          <path v-for="i in 6" :key="i" :d="'M'+(i*8-40)+' 54v'+(30-i*4)+'l10 10h60l15 -15h21'"/>
          <path d="M54 -24h21l17 -17h37M54 -16h26l17 -17h32M54 -8h31l17 -17h27M54 8h19l23 23h33M54 16h15l23 23h37M54 24h11l23 23h41"/>
        </g>
        <circle v-for="x in [-130,130]" :key="x" :cx="x" cy="87" r="7" fill="#081929" stroke="#9bcbd4" stroke-width="3"/>
        <g fill="#fbd38b">
          <circle v-for="i in 14" :key="i" cx="130" :cy="i*10-75" r="3"/>
          <rect v-for="i in 9" :key="i" :x="i*9-119" y="-98" width="5" height="15" rx="1"/>
        </g>
        <use v-for="i in 5" :key="i" href="#res" x="93" :y="i*13-25"/>
        <use v-for="i in 3" :key="i" href="#res" :x="i*26-120" y="64"/>
        <rect x="48" y="-84" width="40" height="25" rx="3" fill="#071929" stroke="#71bdce"/>
        <path d="M-110 54h-10v-82h10M97 -55h20v-20" stroke="#a9dce6"/>
      </g>
      <use v-for="a in [0,90,180,270]" :key="a" href="#pins" :transform="'rotate('+a+')'"/>
      <rect x="-47" y="-47" width="94" height="94" rx="5" fill="#061523" stroke="#69acbd"/>
      <rect x="-42" y="-54" width="94" height="94" rx="5" fill="#10293f" stroke="#97dfeb"/>
      <circle cx="-31" cy="-43" r="3" fill="#8dc7d4"/>
      <path d="M-13 -16H0l8 8h15M-13 -3h8l9 9h19M-13 10h5l8 8h23" stroke="#55d6ee" stroke-width="3"/>
    </g>
  </svg>
</template>
