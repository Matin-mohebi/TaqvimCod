package com.taqvimcod.calendar;

import org.junit.Test;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertTrue;
import static org.junit.Assert.assertFalse;

public class DatesTest {

    @Test
    public void knownNowruzDatesConvertCorrectly() {
        assertJalali(2024, 3, 20, 1403, 1, 1);
        assertJalali(2025, 3, 20, 1403, 12, 30);
        assertJalali(2026, 3, 21, 1405, 1, 1);
    }

    @Test
    public void jalaliLeapYearsHaveCorrectEsfandLength() {
        assertTrue(Dates.isLeapJalaali(1403));
        assertEquals(30, Dates.jalaaliMonthLength(1403, 12));
        assertFalse(Dates.isLeapJalaali(1404));
        assertEquals(29, Dates.jalaaliMonthLength(1404, 12));
    }

    @Test
    public void gregorianJalaliRoundTripAcrossManyYears() {
        for (int gy = 1900; gy <= 2100; gy++) {
            for (int gm = 1; gm <= 12; gm++) {
                int maxDay = gregorianMonthLength(gy, gm);
                for (int gd = 1; gd <= maxDay; gd++) {
                    Dates.JDate j = Dates.toJalaali(gy, gm, gd);
                    Dates.GDate g = Dates.toGregorian(j.jy, j.jm, j.jd);
                    assertEquals("year " + gy + " month " + gm + " day " + gd, gy, g.gy);
                    assertEquals("year " + gy + " month " + gm + " day " + gd, gm, g.gm);
                    assertEquals("year " + gy + " month " + gm + " day " + gd, gd, g.gd);
                }
            }
        }
    }

    @Test
    public void utcAllDayDatesAreIndependentOfDeviceTimezone() {
        int jdn = Dates.j2d(1405, 1, 1);
        long utcMidnight = Dates.dayStartUtcMillis(jdn);
        assertEquals(jdn, Dates.jdnOfMillisUtc(utcMidnight));
        assertEquals(jdn, Dates.jdnOfMillisUtc(Dates.dayStartUtcMillis(jdn + 1) - 1));
        assertEquals(jdn + 1, Dates.jdnOfMillisUtc(Dates.dayStartUtcMillis(jdn + 1)));
    }

    @Test
    public void jalaliMonthLengthsAreWithinExpectedBounds() {
        for (int jy = 1300; jy <= 1500; jy++) {
            for (int jm = 1; jm <= 12; jm++) {
                int length = Dates.jalaaliMonthLength(jy, jm);
                if (jm <= 6) assertEquals(31, length);
                else if (jm <= 11) assertEquals(30, length);
                else assertTrue(length == 29 || length == 30);
            }
        }
    }

    @Test
    public void hijriConversionIsValidForEveryYear() {
        // Regression: the old Kuwaiti port returned hm > 12 for ~half of all
        // years (e.g. 1440 AH), silently dropping lunar holidays.
        for (int gy = 1900; gy <= 2100; gy += 7) {
            for (int gm = 1; gm <= 12; gm++) {
                int jdn = Dates.jdnOfG(gy, gm, 15);
                Dates.HDate h = Dates.hijriFromJdn(jdn, -1);
                assertTrue("month in range " + h.hm, h.hm >= 1 && h.hm <= 12);
                assertTrue("day in range " + h.hd, h.hd >= 1 && h.hd <= 30);
                assertEquals(jdn, Dates.jdnFromHijri(h.hy, h.hm, h.hd, -1));
            }
        }
        // 1 Muharram 1446 (adjust -1, Iran) = 7 July 2024
        Dates.HDate h = Dates.hijriFromJdn(Dates.jdnOfG(2024, 7, 7), -1);
        assertEquals(1446, h.hy);
        assertEquals(1, h.hm);
        assertEquals(1, h.hd);
    }

    private static void assertJalali(int gy, int gm, int gd, int jy, int jm, int jd) {
        Dates.JDate actual = Dates.toJalaali(gy, gm, gd);
        assertEquals(jy, actual.jy);
        assertEquals(jm, actual.jm);
        assertEquals(jd, actual.jd);
        Dates.GDate back = Dates.toGregorian(actual.jy, actual.jm, actual.jd);
        assertEquals(gy, back.gy);
        assertEquals(gm, back.gm);
        assertEquals(gd, back.gd);
    }

    private static int gregorianMonthLength(int year, int month) {
        switch (month) {
            case 2: return (year % 4 == 0 && (year % 100 != 0 || year % 400 == 0)) ? 29 : 28;
            case 4: case 6: case 9: case 11: return 30;
            default: return 31;
        }
    }
}
