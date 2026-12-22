'use client'

import { useState, type ReactNode } from 'react'
import { Card } from '@/components/ui/card'
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from '@/components/ui/accordion'

interface AsideAccordionProps {
  title: string
  defaultOpen?: boolean
  children: ReactNode
  'data-pw'?: string
}

export function AsideAccordion({
  title,
  defaultOpen = true,
  children,
  'data-pw': dataPw,
}: AsideAccordionProps) {
  // A section already open in the server HTML would grow from zero height on first paint and push
  // everything below it down, so opening animates only once the reader has toggled it.
  const [toggled, setToggled] = useState(false)

  return (
    <Card
      className='px-4'
      {...(dataPw && { 'data-pw': dataPw })}
    >
      <Accordion
        type='single'
        collapsible
        defaultValue={defaultOpen ? 'item' : undefined}
        onValueChange={() => setToggled(true)}
      >
        <AccordionItem
          value='item'
          className='border-b-0'
        >
          <AccordionTrigger {...(dataPw && { 'data-pw': `${dataPw}-trigger` })}>
            {title}
          </AccordionTrigger>
          <AccordionContent
            className={toggled ? undefined : 'data-[state=open]:animate-none'}
            data-animates={toggled}
          >
            {children}
          </AccordionContent>
        </AccordionItem>
      </Accordion>
    </Card>
  )
}
