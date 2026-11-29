export var EMPTY_PROMPT_SETS = [
  [
    { label: 'Sickle fever', prompt: 'How should fever in a child with sickle cell disease be evaluated and treated?' },
    { label: 'Toxic ingestion', prompt: 'How should an unknown pediatric ingestion be initially assessed and when is activated charcoal appropriate?' },
    { label: 'Intussusception', prompt: 'What are the red flags, diagnostic steps, and reduction approach for suspected intussusception?' }
  ],
  [
    { label: 'Febrile neonate', prompt: 'What initial workup and empiric antibiotics are recommended for a well-appearing febrile neonate?' },
    { label: 'Kawasaki workup', prompt: 'What clinical and laboratory features support incomplete Kawasaki disease evaluation?' },
    { label: 'NAT red flags', prompt: 'What injury patterns and history features should raise concern for non-accidental trauma?' }
  ],
  [
    { label: 'Sepsis bolus', prompt: 'In pediatric septic shock, when should fluid boluses be limited and vasoactives started?' },
    { label: 'Head injury CT', prompt: 'Which pediatric head injury features should prompt CT or observation?' },
    { label: 'Anaphylaxis epi', prompt: 'What is the recommended IM epinephrine dose for pediatric anaphylaxis and when should it be repeated?' }
  ],
  [
    { label: 'UTI imaging', prompt: 'When should children with febrile UTI receive renal ultrasound or further imaging?' },
    { label: 'Neonatal jaundice', prompt: 'What bilirubin risk factors change phototherapy decisions in a newborn?' },
    { label: 'Dehydration fluids', prompt: 'How should dehydration severity guide oral rehydration versus IV fluids in children?' }
  ],
  [
    { label: 'Croup escalation', prompt: 'When should a child with croup receive nebulized epinephrine and observation?' },
    { label: 'Bilious vomiting', prompt: 'What are the red flags for bilious vomiting in neonates, and what immediate workup is recommended?' },
    { label: 'Status seizure', prompt: 'Outline first- and second-line treatment for pediatric status epilepticus.' }
  ]
];

// The starter questions an empty chat offers: `n` of the server's examples
// (/clinical-assistant/examples) in a random order, or — with none — `n` of
// one of the static sets above, picked at random. The website's empty state
// and the phone app's both ask for 3. Returns a shuffled copy; the list
// passed in is left as it was.
export function pickExamples(n, dynamicExamples) {
  var count = n === undefined || n === null ? 3 : n;
  var given = Array.isArray(dynamicExamples) ? dynamicExamples : [];
  var examples = given.length ? given.slice() : EMPTY_PROMPT_SETS[Math.floor(Math.random() * EMPTY_PROMPT_SETS.length)].slice();
  for (var i = examples.length - 1; i > 0; i--) {
    var j = Math.floor(Math.random() * (i + 1));
    var tmp = examples[i];
    examples[i] = examples[j];
    examples[j] = tmp;
  }
  return examples.slice(0, count);
}
