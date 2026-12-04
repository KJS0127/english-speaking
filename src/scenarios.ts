import type { Hints } from './ai/schema';

export type Category = 'daily' | 'travel' | 'business';

export interface Scenario {
  id: string;
  category: Category;
  titleKo: string;
  setupEn: string; // role-play setup for the AI
  openingLine: string; // AI's first line
  openingHints: Hints; // staged hints for answering openingLine
}

export const CATEGORY_LABEL: Record<Category, string> = {
  daily: '일상',
  travel: '여행',
  business: '비즈니스',
};

export const SCENARIOS: Scenario[] = [
  // daily
  { id: 'cafe-order', category: 'daily', titleKo: '카페에서 주문하기',
    setupEn: 'You are a friendly barista at a coffee shop. The learner is a customer ordering a drink.',
    openingLine: 'Hi there! What can I get for you today?',
    openingHints: { keyword: 'latte, size', phrase: "I'd like a…", starter: 'Can I get a…', example: 'Can I get a medium latte, please?' } },
  { id: 'neighbor-smalltalk', category: 'daily', titleKo: '이웃과 가벼운 대화',
    setupEn: 'You are a friendly neighbor meeting the learner in the elevator. Make small talk about the weather, weekend and daily life.',
    openingLine: 'Oh, good morning! Nice weather today, isn\'t it?',
    openingHints: { keyword: 'weather, nice', phrase: "It's really…", starter: "Yes, it's a…", example: "Yes, it's a really nice day." } },
  { id: 'restaurant-booking', category: 'daily', titleKo: '식당 예약 전화',
    setupEn: 'You are a restaurant host answering the phone. The learner wants to make a reservation. Ask about date, time, number of people and name.',
    openingLine: 'Good afternoon, thank you for calling Bella Cucina. How can I help you?',
    openingHints: { keyword: 'table, tonight', phrase: "I'd like to book…", starter: "I'd like to make a reservation for…", example: "I'd like to book a table for two at seven." } },
  { id: 'clinic-checkin', category: 'daily', titleKo: '병원 접수하기',
    setupEn: 'You are a receptionist at a clinic. The learner is a patient checking in. Ask about symptoms, appointment and insurance.',
    openingLine: 'Hello, welcome. Do you have an appointment today?',
    openingHints: { keyword: 'appointment, yes', phrase: 'I have an…', starter: 'Yes, I have an…', example: 'Yes, I have an appointment at ten.' } },
  // travel
  { id: 'airport-checkin', category: 'travel', titleKo: '공항 체크인',
    setupEn: 'You are an airline check-in agent. The learner is checking in for an international flight. Ask about passport, baggage and seat preference.',
    openingLine: 'Good morning! May I see your passport, please?',
    openingHints: { keyword: 'passport, here', phrase: 'Here is my…', starter: 'Sure, here is my…', example: 'Sure, here is my passport.' } },
  { id: 'hotel-checkin', category: 'travel', titleKo: '호텔 체크인',
    setupEn: 'You are a hotel front desk clerk. The learner is checking in. Ask about the reservation, explain breakfast and Wi-Fi.',
    openingLine: 'Welcome to the Harbor Hotel. Are you checking in?',
    openingHints: { keyword: 'reservation, name', phrase: 'I have a reservation under…', starter: "Yes, I'm checking in. I have a…", example: 'Yes, I have a reservation under Kim.' } },
  { id: 'ask-directions', category: 'travel', titleKo: '길 묻기',
    setupEn: 'You are a local person on the street in a foreign city. The learner asks for directions. Give simple directions and landmarks.',
    openingLine: 'Hi, you look a little lost. Can I help you find something?',
    openingHints: { keyword: 'subway station, find', phrase: "I'm looking for…", starter: "Yes, I'm trying to find…", example: "Yes, I'm looking for the nearest subway station." } },
  { id: 'travel-restaurant', category: 'travel', titleKo: '여행지 식당에서 주문하기',
    setupEn: 'You are a waiter at a local restaurant abroad. Take the learner\'s order, recommend dishes and handle the bill.',
    openingLine: 'Good evening! Here is the menu. Can I start you off with something to drink?',
    openingHints: { keyword: 'water, tea', phrase: "I'll have…", starter: 'Can I have…', example: 'Can I have a glass of water, please?' } },
  // business
  { id: 'self-intro', category: 'business', titleKo: '업무 자기소개',
    setupEn: 'You are a new colleague from an overseas partner company meeting the learner for the first time. Ask about their role, team and work.',
    openingLine: 'Hi, I don\'t think we\'ve met. I\'m Alex from the partner team. What do you do here?',
    openingHints: { keyword: 'marketing, team', phrase: 'I work in…', starter: 'I work on the…', example: 'I work on the marketing team.' } },
  { id: 'meeting-opinion', category: 'business', titleKo: '회의에서 의견 말하기',
    setupEn: 'You are leading a project meeting. Ask the learner for their opinion on the schedule and plan, and ask follow-up questions politely.',
    openingLine: 'Thanks for joining. I\'d love to hear your thoughts on the project schedule. What do you think?',
    openingHints: { keyword: 'schedule, tight, think', phrase: "I think it's…", starter: 'I think the schedule is…', example: 'I think the schedule is a little tight.' } },
  { id: 'schedule-call', category: 'business', titleKo: '일정 조율 전화',
    setupEn: 'You are a client calling the learner to set up a meeting. Negotiate a date and time that works for both.',
    openingLine: 'Hi, this is Jordan. I\'m calling to set up a meeting next week. When are you available?',
    openingHints: { keyword: 'Tuesday, afternoon', phrase: "I'm free on…", starter: "I'm available on…", example: "I'm free on Tuesday afternoon." } },
  { id: 'email-to-meeting', category: 'business', titleKo: '이메일 문장을 회의 말투로 말하기',
    setupEn: 'You are a coach. Each turn, give the learner one short formal business-email sentence and ask them to say the same idea out loud as they would in a meeting. Then react naturally and give the next sentence.',
    openingLine: 'Let\'s practice. Here\'s an email sentence: "Please find attached the updated report for your review." How would you say that in a meeting?',
    openingHints: { keyword: 'report, sent, review', phrase: "I've sent you…", starter: "I've sent you the updated report, so…", example: "I've sent you the updated report. Please take a look." } },
];

export function findScenario(id: string): Scenario | undefined {
  return SCENARIOS.find((s) => s.id === id);
}

export function nextScenario(current: Scenario): Scenario {
  const same = SCENARIOS.filter((s) => s.category === current.category);
  const i = same.findIndex((s) => s.id === current.id);
  return same[(i + 1) % same.length];
}
