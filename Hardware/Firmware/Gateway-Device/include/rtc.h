/**
 * Copyright (c) 2026 Bora Eryilmaz
 */

#ifndef RTC_H
#define RTC_H

#include <stdint.h>

class RTClock {
 public:
  RTClock();

  void init() const;
  void auto_wakeup(uint16_t period) const;
  void sleep() const;

 private:
};

#endif
